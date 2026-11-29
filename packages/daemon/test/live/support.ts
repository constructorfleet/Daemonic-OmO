import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { BREAKGLASS_TOKEN_FILE } from "../../src/config/secrets"
import { CLIENT_ID, MockIdp } from "../auth/mock-idp"
import { CONTRACT, omoChildEnv, parseThreadList } from "../contract/harness"
import {
  BUN_SHIM,
  closeThreads,
  createThread,
  DAEMON_CLI,
  mustCommand,
  runOmo,
  type LiveCommand,
} from "./live-process"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const ADMIN_SUBJECT = "odm-qa-admin"

export type { LiveCommand } from "./live-process"

export interface LiveDaemon {
  diagnostics(): string
  stop(): Promise<void>
}

export interface LiveEnvironment {
  readonly root: string
  readonly agentDir: string
  readonly project: string
  readonly home: string
  readonly origin: string
  readonly idp: MockIdp
  runOmo(args: readonly string[]): Promise<LiveCommand>
  createThread(name: string): Promise<string>
  startDaemon(): Promise<LiveDaemon>
  stop(): Promise<void>
}

export async function startLiveEnvironment(): Promise<LiveEnvironment> {
  const root = await mkdtemp(join(tmpdir(), "omo-daemonic-live-"))
  const agentDir = join(root, "agent")
  const project = join(root, "project")
  const home = join(root, "daemon-home")
  let idp: MockIdp | undefined
  let hostStarted = false
  const servers: LiveDaemon[] = []
  try {
    await Promise.all([mkdir(agentDir), mkdir(project)])
    const gitEnv = { ...omoChildEnv(null), GIT_CONFIG_NOSYSTEM: "1", GIT_MASTER: "1" }
    await mustCommand({ executable: "git", args: ["init", "-q", "-b", "main"], cwd: project, env: gitEnv })
    await mustCommand(
      {
        executable: "git",
        args: ["-c", "user.name=omo-daemonic-live", "-c", "user.email=live@invalid", "commit", "-q", "--allow-empty", "-m", "init"],
        cwd: project,
        env: gitEnv,
      },
    )

    const mockIdp = await MockIdp.start()
    idp = mockIdp
    mockIdp.identity = {
      sub: ADMIN_SUBJECT,
      email: "odm-qa-admin@example.test",
      email_verified: true,
      name: "omo-daemonic live QA",
    }
    const probe = await import("node:net").then(({ createServer }) =>
      new Promise<number>((resolvePort, reject) => {
        const server = createServer()
        server.listen(0, "127.0.0.1", () => {
          const address = server.address()
          if (address === null || typeof address === "string") {
            server.close(() => reject(new TypeError("ephemeral listener did not expose its port")))
            return
          }
          server.close((error) => error === undefined ? resolvePort(address.port) : reject(error))
        })
      }))
    const origin = `http://127.0.0.1:${probe}`
    const secrets = join(home, "secrets")
    await mkdir(secrets, { recursive: true })
    const clientSecret = join(secrets, "oidc-client-secret")
    await writeFile(clientSecret, "odm-live-test-client-secret\n", { mode: 0o600 })
    await chmod(clientSecret, 0o600)
    await writeFile(join(home, "config.jsonc"), JSON.stringify({
      listen: { host: "127.0.0.1", port: probe },
      publicUrl: origin,
      oidc: {
        issuer: mockIdp.issuer,
        clientId: CLIENT_ID,
        clientSecretFile: "secrets/oidc-client-secret",
        scopes: ["openid", "profile", "email"],
        redirectPath: "/auth/callback",
        adminSubjects: [{ issuer: mockIdp.issuer, sub: ADMIN_SUBJECT }],
      },
      users: {
        allowSelfSignup: false,
        defaultAgentDirRoot: join(root, "agents"),
        bootstrapAdmin: { oidcSub: ADMIN_SUBJECT, agentDir },
      },
      // A host the daemon itself (re)starts gets only forwarded variables; without this, a host restarted after
      // `omo daemon stop` has no provider key and every prompt waits in delivery.
      ...(CONTRACT.spend ? { omo: { passEnv: CONTRACT.providerEnv } } : {}),
    }, null, 2))

    const live: LiveEnvironment = {
      root,
      agentDir,
      project,
      home,
      origin,
      idp: mockIdp,
      runOmo: (args) => runOmo(project, agentDir, args),
      createThread: (name) => createThread(project, agentDir, name),
      async startDaemon() {
        const child = spawn(BUN_SHIM, [DAEMON_CLI, "serve"], {
          cwd: REPO_ROOT,
          env: { ...omoChildEnv(agentDir), OMO_DAEMONIC_HOME: home },
          stdio: ["ignore", "pipe", "pipe"],
        })
        if (child.stdout === null || child.stderr === null) {
          child.kill("SIGTERM")
          throw new Error("daemon child did not expose its output streams")
        }
        const lines = createInterface({ input: child.stdout })
        let stderrTail = ""
        let foundReady = false
        let resolveReady!: () => void
        const ready = new Promise<void>((resolveReadySignal) => {
          resolveReady = resolveReadySignal
        })
        const stdoutTask = (async () => {
          for await (const line of lines) {
            if (!foundReady && line.startsWith("omo-daemonic listening at ")) {
              foundReady = true
              resolveReady()
            }
          }
          if (!foundReady) throw new Error(`daemon exited before ready: ${stderrTail}`)
        })()
        const stderrTask = (async () => {
          for await (const chunk of child.stderr!) stderrTail = `${stderrTail}${String(chunk)}`.slice(-2000)
        })()
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([
            ready,
            stdoutTask,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error(`daemon did not become ready: ${stderrTail}`)), 60_000)
            }),
          ])
        } catch (error) {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM")
          await Promise.all([stdoutTask.catch(() => undefined), stderrTask.catch(() => undefined)])
          throw error
        } finally {
          if (timer !== undefined) clearTimeout(timer)
        }
        let stopped = false
        const daemon: LiveDaemon = {
          diagnostics() {
            return CONTRACT.providerEnv.reduce((log, name) => {
              const secret = process.env[name]
              return secret === undefined ? log : log.replaceAll(secret, "[redacted]")
            }, stderrTail)
          },
          async stop() {
            if (stopped) return
            stopped = true
            if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM")
            await Promise.all([stdoutTask, stderrTask])
          },
        }
        servers.push(daemon)
        return daemon
      },
      async stop() {
        let cleanupError: unknown
        try {
          for (const server of [...servers].reverse()) await server.stop()
          const listed = parseThreadList((await runOmo(project, agentDir, ["thread", "list", "--json", "--all-scope"])).json)
          const open = listed.filter((thread) => thread.state !== "inactive" && thread.state !== "archived")
          if (open.length > 0) {
            await closeThreads(project, agentDir, open)
          }
        } catch (error) {
          cleanupError = error
        }
        try {
          const stopped = await runOmo(project, agentDir, ["daemon", "stop", "--drain", "--all", "--wait", "--timeout", "60"])
          if (stopped.exitCode !== 0) throw new Error(`temp omo daemon stop failed: ${stopped.stderr.slice(-1500)}`)
          const gc = await runOmo(project, agentDir, ["daemon", "gc", "--json"])
          if (gc.exitCode !== 0) throw new Error(`temp omo daemon gc failed: ${gc.stderr.slice(-1500)}`)
        } catch (error) {
          cleanupError ??= error
        } finally {
          try {
            await idp?.stop()
          } finally {
            await rm(root, { recursive: true, force: true })
          }
        }
        if (cleanupError !== undefined) throw cleanupError
      },
    }

    hostStarted = true
    const pinned = await live.runOmo(["daemon", "run", "--json", "--pinned"])
    if (pinned.exitCode !== 0) throw new Error(`could not pin temp omo host: ${pinned.stderr.slice(-1500)}`)
    return live
  } catch (error) {
    try {
      if (hostStarted) await runOmo(project, agentDir, ["daemon", "stop", "--drain", "--all", "--wait", "--timeout", "60"])
    } finally {
      try {
        await idp?.stop()
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
    throw error
  }
}

export async function health(live: LiveEnvironment): Promise<Record<string, unknown>> {
  const body = await authenticatedJson(live, "/api/v1/health")
  if (typeof body["incarnation"] !== "string") throw new TypeError("health response omitted its incarnation")
  return body
}

export async function listedThreads(live: LiveEnvironment): Promise<readonly Record<string, unknown>[]> {
  const body = await authenticatedJson(live, "/api/v1/threads")
  if (!Array.isArray(body["items"])) throw new TypeError("thread list response omitted items")
  return body["items"].filter(isRecord)
}

async function authenticatedJson(live: LiveEnvironment, path: string): Promise<Record<string, unknown>> {
  const token = (await readFile(join(live.home, "secrets", BREAKGLASS_TOKEN_FILE), "utf8")).trim()
  const response = await fetch(new URL(path, live.origin), {
    headers: { authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error(`${path} returned ${response.status}: ${(await response.text()).slice(0, 1000)}`)
  const body: unknown = await response.json()
  if (!isRecord(body)) throw new TypeError(`${path} response was not an object`)
  return body
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
