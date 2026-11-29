import type { Database } from "bun:sqlite"
import { join } from "node:path"
import type { LoadedConfig } from "./config"
import { createOidcClient, readClientSecret } from "./auth/oidc"
import { createRepositories } from "./db/repos"
import { FsError, type Clock, type Fs } from "./core/ports"
import { BridgeClient } from "./omo/bridge-client"
import { OmoCli } from "./omo/host"
import { TESTED_OMO_VERSION } from "./omo/probe"
import { readHealth } from "./health"
import { external } from "./cli/common"

export interface DoctorCheck {
  readonly name: string
  readonly ok: boolean
  readonly detail: string
}

export interface DoctorProbe {
  readonly name: string
  run(): Promise<{ readonly ok: boolean; readonly detail: string }>
}

export interface DoctorReport {
  readonly ok: boolean
  readonly probes: readonly DoctorCheck[]
}

export interface DoctorDependencies {
  readonly loaded: LoadedConfig
  readonly db: Database
  readonly clock: Clock
  readonly fs: Fs
  readonly env: Readonly<Record<string, string | undefined>>
}

function commandProbe(name: string, action: () => Promise<{ readonly ok: boolean; readonly detail: string }>): DoctorProbe {
  return { name, run: action }
}

/**
 * launchd supervises the daemon only on macOS. Elsewhere (the Docker image) the container runtime restarts
 * `serve`, so the probe reports itself as not applicable instead of failing on a missing `launchctl`.
 */
export function launchdProbe(platform: NodeJS.Platform, timeoutMs: number): DoctorProbe {
  return commandProbe("launchd.loaded", async () => {
    if (platform !== "darwin") return { ok: true, detail: `not applicable on ${platform}; the service manager supervises serve` }
    const userId = process.getuid?.()
    if (userId === undefined) return { ok: false, detail: "launchd requires a process user id" }
    const result = await external(["launchctl", "print", `gui/${userId}/dev.omo-daemonic.daemon`], timeoutMs)
    return { ok: result.code === 0, detail: result.code === 0 ? "loaded" : result.stderr.trim() || `launchctl exited ${result.code}` }
  })
}

/**
 * An agent dir is ready when its `auth.json` providers pass `omo auth`, or, without provider entries, when
 * `omo.passEnv` forwards at least one set variable (a container's provider key).
 */
export function agentDirProbe(
  name: string,
  agentDir: string,
  deps: { readonly fs: Fs; readonly cli: Pick<OmoCli, "authCheck">; readonly forwardedEnv: readonly string[] },
): DoctorProbe {
  const { fs, cli, forwardedEnv } = deps
  const withoutProviders = (reason: string): { readonly ok: boolean; readonly detail: string } => forwardedEnv.length > 0
    ? { ok: true, detail: `${agentDir}: ${reason}; omo.passEnv forwards ${forwardedEnv.join(", ")}` }
    : { ok: false, detail: `${agentDir}: ${reason}` }
  return commandProbe(name, async () => {
    const status = await fs.stat(agentDir)
    if (status.kind !== "directory") return { ok: false, detail: `${agentDir} is not a directory` }
    let authFile
    try {
      authFile = await fs.stat(join(agentDir, "auth.json"))
    } catch (error) {
      if (error instanceof FsError && error.code === "not_found") return withoutProviders("auth.json has no provider credentials")
      throw error
    }
    if (authFile.kind !== "file") return { ok: false, detail: `${agentDir}: auth.json is not a file` }
    const auth: unknown = JSON.parse(new TextDecoder().decode(await fs.readFileRange(authFile.path, 0, authFile.size)))
    if (auth === null || typeof auth !== "object" || Array.isArray(auth)) {
      return { ok: false, detail: `${agentDir}: auth.json is not a provider map` }
    }
    const providers = Object.keys(auth)
    if (providers.length === 0) return withoutProviders("auth.json has no provider credentials")
    const results = []
    for (const provider of providers) results.push({ provider, ...(await cli.authCheck(provider)) })
    return {
      ok: results.every(({ ok }) => ok),
      detail: `${agentDir}: ${results.map(({ provider, ok }) => `${provider} ${ok ? "ready" : "unavailable"}`).join(", ")}`,
    }
  })
}

export async function runDoctor(probes: readonly DoctorProbe[]): Promise<DoctorReport> {
  const checks = await Promise.all(probes.map(async ({ name, run }): Promise<DoctorCheck> => {
    try {
      return { name, ...(await run()) }
    } catch (error) {
      return { name, ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
  }))
  return { ok: checks.every((check) => check.ok), probes: checks }
}

export async function inspectDaemon(deps: DoctorDependencies): Promise<DoctorReport> {
  const { loaded, db, clock, fs, env } = deps
  const users = createRepositories(db).users.list()
  const dirs = [...new Set([
    ...users.map((user) => user.agentDir),
    loaded.config.users.bootstrapAdmin.agentDir,
  ])]
  const gateways = dirs.map((agentDir) => new BridgeClient({
    agentDir,
    omo: loaded.config.omo,
    clock,
    fs,
    baseEnv: env,
    commandTimeoutMs: loaded.config.limits.omoCommandTimeoutMs,
    requestTimeoutMs: loaded.config.limits.omoCommandTimeoutMs,
    commandStderrTailChars: loaded.config.limits.omoCommandStderrTailChars,
    bridgeStderrTailChars: loaded.config.limits.bridgeStderrTailChars,
    stopGraceMs: loaded.config.limits.bridgeStopGraceMs,
    backoff: {
      initialMs: loaded.config.limits.bridgeRestartBackoffInitialMs,
      factor: loaded.config.limits.bridgeRestartBackoffFactor,
      maxMs: loaded.config.limits.bridgeRestartBackoffMaxMs,
    },
  }))
  const probes: DoctorProbe[] = [
    commandProbe("bun.version", async () => ({
      ok: Bun.version === "1.4.4",
      detail: `Bun ${Bun.version}; required 1.4.4`,
    })),
    commandProbe("config.valid", async () => ({ ok: true, detail: loaded.home.configFile })),
    commandProbe("port.owned", async () => {
      const health = await readHealth(loaded)
      return { ok: health.status === 200, detail: `health endpoint returned HTTP ${health.status}` }
    }),
    commandProbe("oidc.discovery", async () => {
      const config = loaded.config.oidc
      if (config === undefined) return { ok: true, detail: "OIDC is not configured" }
      const client = createOidcClient(config, {
        clientSecret: await readClientSecret(config.clientSecretFile),
        redirectUri: new URL(config.redirectPath, loaded.config.publicUrl).href,
        clock,
        timeoutMs: loaded.config.limits.oidcProviderTimeoutMs,
      })
      await client.discover()
      return { ok: true, detail: `discovery succeeded for ${config.issuer}` }
    }),
    launchdProbe(process.platform, loaded.config.limits.cliCommandTimeoutMs),
  ]
  const clients = gateways.map((gateway, index) => {
    const agentDir = dirs[index] ?? loaded.config.users.bootstrapAdmin.agentDir
    return {
      agentDir,
      gateway,
      cli: new OmoCli({
        bin: loaded.config.omo.bin,
        agentDir,
        baseEnv: env,
        passEnv: loaded.config.omo.passEnv,
        clock,
        timeoutMs: loaded.config.limits.omoCommandTimeoutMs,
        stderrTailChars: loaded.config.limits.omoCommandStderrTailChars,
      }),
    }
  })
  const forwardedEnv = (loaded.config.omo.passEnv ?? []).filter((name) => (env[name] ?? "") !== "")
  const first = clients[0]
  probes.push(commandProbe("omo.version", async () => {
    if (first === undefined) return { ok: false, detail: "no agent directory configured" }
    const result = await first.cli.version()
    return { ok: result.version === TESTED_OMO_VERSION, detail: result.detail }
  }))
  for (const { agentDir, gateway, cli } of clients) {
    const sub = users.find((user) => user.agentDir === agentDir)?.oidcSub ?? "bootstrap"
    probes.push(
      commandProbe("sdk.load", async () => {
        const probe = await gateway.probe()
        return { ok: probe.sdkLoad === "ok", detail: probe.detail ?? probe.sdkLoad }
      }),
      commandProbe("thread.list", async () => {
        const listed = await gateway.list({ allScope: true })
        return listed.kind === "ok"
          ? { ok: true, detail: `${listed.value.length} threads listed` }
          : { ok: false, detail: `${listed.code}: ${listed.message}` }
      }),
      commandProbe("schedule.list", async () => {
        const listed = await cli.scheduleList()
        return listed.kind === "ok"
          ? { ok: listed.value.invalid === 0, detail: `${listed.value.jobs} schedules; ${listed.value.invalid} invalid` }
          : { ok: false, detail: `${listed.code}: ${listed.message}` }
      }),
      agentDirProbe(`agentDir.${sub}`, agentDir, { fs, cli, forwardedEnv }),
    )
  }
  try {
    return await runDoctor(probes)
  } finally {
    await Promise.all(gateways.map((gateway) => gateway.stop()))
  }
}

