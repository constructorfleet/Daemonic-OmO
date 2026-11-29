import type { Database } from "bun:sqlite"
import { homedir } from "node:os"

import { ApiError } from "../api/errors"
import { json, userRoute } from "../api/routes"
import type { FeatureContext } from "../api/context"
import { ServiceKey } from "../api/services"
import { expandTilde } from "../config/paths"
import type { Clock, Fs, Gateway, GatewayFactory } from "../core/ports"
import type { EventLedger } from "../db/ledger"
import { BridgeClient } from "../omo/bridge-client"
import { readCompatReport, saveCompatReport } from "../omo/compat"
import { OmoCli } from "../omo/host"
import { runCompatProbe, type CompatReport } from "../omo/probe"
import { inspectDaemon } from "../doctor"

export const OMO = new ServiceKey<OmoFeature>("omo")

export interface OmoFeature {
  /** The Gateway for one agent dir: one bridge child per agent dir, shared by every caller. */
  gatewayFor(agentDir: string): Gateway
  /** Probes every user's agent dir; call once on daemon start. */
  start(): Promise<CompatReport>
  probe(): Promise<CompatReport>
  /** The newest stored report, as `/health` serves it. */
  compat(): CompatReport | null
  stop(): Promise<void>
}

/**
 * omo gateway feature: per-agent-dir bridge clients, the compatibility probe on start and on every omo-ai
 * version change, and the stored CompatReport (`meta`, `daemon.compat` events).
 */
export function register(ctx: FeatureContext): OmoFeature {
  const gateways = new Map<string, Gateway>()
  const clients = new Map<string, BridgeClient>()
  let running: Promise<CompatReport> | null = null
  let rerun = false

  const gatewayFor = (agentDir: string): Gateway => {
    const existing = gateways.get(agentDir)
    if (existing !== undefined) return existing
    if (ctx.gatewayFactory !== undefined) {
      const gateway = ctx.gatewayFactory(agentDir)
      gateways.set(agentDir, gateway)
      return gateway
    }
    const client = new BridgeClient({
      agentDir,
      omo: ctx.config.omo,
      clock: ctx.clock,
      fs: ctx.fs,
      baseEnv: ctx.env,
      requestTimeoutMs: ctx.config.limits.omoCommandTimeoutMs,
      commandTimeoutMs: ctx.config.limits.omoCommandTimeoutMs,
      commandStderrTailChars: ctx.config.limits.omoCommandStderrTailChars,
      bridgeStderrTailChars: ctx.config.limits.bridgeStderrTailChars,
      stopGraceMs: ctx.config.limits.bridgeStopGraceMs,
      backoff: {
        initialMs: ctx.config.limits.bridgeRestartBackoffInitialMs,
        factor: ctx.config.limits.bridgeRestartBackoffFactor,
        maxMs: ctx.config.limits.bridgeRestartBackoffMaxMs,
      },
      onVersionChange: async () => {
        // A change seen by a probe's own calls must not await that probe: rerun it after it finishes instead.
        if (running !== null) rerun = true
        else await probe()
      },
    })
    gateways.set(agentDir, client)
    clients.set(agentDir, client)
    return client
  }

  const agentDirs = (): readonly string[] => {
    const users = ctx.repos.users.list()
    const bootstrap = expandTilde(ctx.config.users.bootstrapAdmin.agentDir, ctx.env.HOME ?? homedir())
    return [...new Set([...users.map((user) => user.agentDir), bootstrap])]
  }

  const probeOnce = async (): Promise<CompatReport> => {
    const targets = agentDirs().map((agentDir) => ({
      agentDir,
      gateway: gatewayFor(agentDir),
      cli: new OmoCli({
        bin: ctx.config.omo.bin,
        agentDir,
        baseEnv: ctx.env,
        passEnv: ctx.config.omo.passEnv,
        clock: ctx.clock,
        timeoutMs: ctx.config.limits.omoCommandTimeoutMs,
        stderrTailChars: ctx.config.limits.omoCommandStderrTailChars,
      }),
    }))
    const report = await runCompatProbe({ clock: ctx.clock, fs: ctx.fs, targets })
    saveCompatReport(ctx.db, ctx.ledger, report)
    return report
  }

  const probe = (): Promise<CompatReport> => {
    if (running !== null) {
      rerun = true
      return running
    }
    running = (async () => {
      try {
        let report = await probeOnce()
        while (rerun) {
          rerun = false
          report = await probeOnce()
        }
        return report
      } finally {
        running = null
      }
    })()
    return running
  }

  const feature: OmoFeature = {
    gatewayFor,
    start: probe,
    probe,
    compat: () => readCompatReport(ctx.db),
    stop: async () => {
      await Promise.all([...clients.values()].map((client) => client.stop()))
      clients.clear()
      gateways.clear()
    },
  }
  ctx.services.provide(OMO, feature)
  ctx.addRoute(userRoute(ctx, {
    method: "GET",
    path: "/api/v1/admin/compat",
    handle: async ({ principal }) => {
      if (principal.user.role !== "admin") throw new ApiError("forbidden", "admin role required")
      return json(await inspectDaemon({
        loaded: { config: ctx.config, secrets: ctx.secrets, home: ctx.home },
        db: ctx.db,
        clock: ctx.clock,
        fs: ctx.fs,
        env: ctx.env,
      }))
    },
  }))
  return feature
}
