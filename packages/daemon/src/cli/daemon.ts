import { chmod, mkdir, realpath, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { systemRng } from "../config"
import { createApp } from "../app"
import { startServer } from "../api/server"
import { OmoCli } from "../omo/host"
import { inspectDaemon } from "../doctor"
import { readHealth } from "../health"
import { renderLaunchAgentPlist } from "./launchd"
import { SystemClock, SystemFs, SystemGit } from "./system"
import { CliError, external, openDatabase, readConfig, requireSuccess } from "./common"
import { waitForReady } from "./readiness"

const LAUNCHD_LABEL = "dev.omo-daemonic.daemon"

function launchdDomain(): string {
  const userId = process.getuid?.()
  if (userId === undefined) throw new CliError("launchd requires a process user id")
  return `gui/${userId}`
}

function launchAgentPath(): string {
  return join(homedir(), "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`)
}

async function bootoutIfLoaded(timeoutMs: number): Promise<void> {
  const target = `${launchdDomain()}/${LAUNCHD_LABEL}`
  const current = await external(["launchctl", "print", target], timeoutMs)
  if (current.code !== 0) {
    if (current.stderr.includes("Could not find service")) return
    requireSuccess(current, "launchctl print")
  }
  requireSuccess(await external(["launchctl", "bootout", "--wait", target], timeoutMs), "launchctl bootout")
}

function assertNever(value: never): never {
  throw new TypeError(`unexpected service action: ${JSON.stringify(value)}`)
}

async function waitForService(loaded: Awaited<ReturnType<typeof readConfig>>): Promise<void> {
  const clock = new SystemClock()
  const { limits } = loaded.config
  await waitForReady({
    check: async () => {
      const health = await readHealth(loaded, limits.cliStartupPollIntervalMs)
      if (health.status !== 200) throw new CliError(`health endpoint returned HTTP ${health.status}: ${health.body}`)
      return true
    },
    clock,
    timeoutMs: limits.cliStartupTimeoutMs,
    pollIntervalMs: limits.cliStartupPollIntervalMs,
  })
}

async function serve(): Promise<void> {
  const loaded = await readConfig()
  const clock = new SystemClock()
  const app = await createApp({
    loaded,
    clock,
    rng: systemRng(),
    fs: new SystemFs(),
    git: new SystemGit(loaded.config.limits.gitCommandTimeoutMs),
    env: process.env,
  })
  let server: ReturnType<typeof startServer> | undefined
  let signalStop: () => void = () => undefined
  const stopped = new Promise<void>((resolveSignal) => { signalStop = resolveSignal })
  const stop = (): void => signalStop()
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  try {
    await app.start()
    server = startServer(app.fetch, loaded.config.listen)
    console.log(`omo-daemonic listening at ${loaded.config.publicUrl} (incarnation ${app.incarnation})`)
    await stopped
  } finally {
    process.removeListener("SIGINT", stop)
    process.removeListener("SIGTERM", stop)
    await server?.stop(true)
    await app.shutdown()
  }
}

async function install(): Promise<void> {
  const loaded = await readConfig()
  const userHome = homedir()
  const plistPath = launchAgentPath()
  const bunPath = join(userHome, ".omo-daemonic", "runtime", "bun-1.4.4", "bun")
  const entryPath = await realpath(fileURLToPath(new URL("./main.ts", import.meta.url)))
  await mkdir(join(userHome, "Library", "LaunchAgents"), { recursive: true })
  await writeFile(plistPath, renderLaunchAgentPlist({
    bunPath,
    entryPath,
    daemonHome: loaded.home.home,
    userHome,
  }), { mode: 0o600 })
  await chmod(plistPath, 0o600)
  requireSuccess(
    await external(["launchctl", "bootstrap", launchdDomain(), plistPath], loaded.config.limits.cliCommandTimeoutMs),
    "launchctl bootstrap",
  )
  await waitForService(loaded)
  console.log(`installed ${plistPath}`)
}

async function uninstall(): Promise<void> {
  const loaded = await readConfig()
  await bootoutIfLoaded(loaded.config.limits.cliCommandTimeoutMs)
  await rm(launchAgentPath(), { force: true })
  console.log(`uninstalled ${LAUNCHD_LABEL}`)
}

async function serviceAction(action: "start" | "stop" | "status" | "open"): Promise<void> {
  const loaded = await readConfig()
  switch (action) {
    case "start":
      requireSuccess(
        await external(
          ["launchctl", "bootstrap", launchdDomain(), launchAgentPath()],
          loaded.config.limits.cliCommandTimeoutMs,
        ),
        "launchctl bootstrap",
      )
      await waitForService(loaded)
      console.log("started")
      return
    case "stop":
      await bootoutIfLoaded(loaded.config.limits.cliCommandTimeoutMs)
      console.log("stopped")
      return
    case "status": {
      const health = await readHealth(loaded)
      if (health.status !== 200) throw new CliError(`health endpoint returned HTTP ${health.status}: ${health.body}`)
      console.log(health.body)
      return
    }
    case "open":
      console.log(loaded.config.publicUrl)
      requireSuccess(await external(["open", loaded.config.publicUrl], loaded.config.limits.cliCommandTimeoutMs), "open")
      return
    default:
      return assertNever(action)
  }
}

async function doctor(json: boolean): Promise<void> {
  const loaded = await readConfig()
  const db = await openDatabase(loaded.home.databaseFile)
  let report
  try {
    report = await inspectDaemon({ loaded, db, clock: new SystemClock(), fs: new SystemFs(), env: process.env })
  } finally {
    db.close()
  }
  if (json) console.log(JSON.stringify(report, null, 2))
  else {
    for (const probe of report.probes) console.log(`${probe.ok ? "ok" : "FAIL"} ${probe.name}: ${probe.detail}`)
  }
  if (!report.ok) process.exitCode = 1
}

export async function runDaemonCommand(command: string, args: readonly string[]): Promise<void> {
  switch (command) {
    case "serve":
      if (args.length > 0) throw new CliError("serve does not accept arguments")
      return serve()
    case "install":
      if (args.length > 0) throw new CliError("install does not accept arguments")
      return install()
    case "uninstall":
      if (args.length > 0) throw new CliError("uninstall does not accept arguments")
      return uninstall()
    case "start":
    case "stop":
    case "status":
    case "open":
      if (args.length > 0) throw new CliError(`${command} does not accept arguments`)
      return serviceAction(command)
    case "doctor":
      if (args.length > 1 || args[0] !== undefined && args[0] !== "--json") {
        throw new CliError("usage: omo-daemonic doctor [--json]")
      }
      return doctor(args[0] === "--json")
    default:
      throw new CliError(`unknown daemon command: ${command}`)
  }
}
