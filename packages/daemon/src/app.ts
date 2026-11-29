import { fileURLToPath } from "node:url"
import { join } from "node:path"
import type { FeatureContext, FeatureModule } from "./api/context"
import { coreRoutes } from "./api/core-routes"
import { createEventFeed } from "./api/feed"
import { createIdempotency } from "./api/idempotency"
import { Router, type RouteDescription } from "./api/routes"
import { createHttpHandler, type FetchHandler } from "./api/server"
import { GUARD, Services } from "./api/services"
import { createStreamHub, type StreamHub } from "./api/sse"
import type { Env, LoadedConfig } from "./config"
import { isPlainObject } from "./config/reader"
import { ulid } from "./core/ids"
import type { Clock, Fs, GatewayFactory, Git, Rng } from "./core/ports"
import { openDb } from "./db/db"
import { EventLedger } from "./db/ledger"
import { migrate } from "./db/migrations"
import { createRepositories } from "./db/repos"
import { LOOP_ENGINE } from "./loops/engine"
import { OMO } from "./features/omo"
import { RUNS } from "./runs/engine"
import { SCHEDULER } from "./scheduler/scheduler"

const FEATURES_DIR = fileURLToPath(new URL("./features", import.meta.url))
const DEFAULT_STATIC_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url))
const PACKAGE_JSON = new URL("../package.json", import.meta.url)

export interface AppOptions {
  readonly loaded: LoadedConfig
  readonly clock: Clock
  readonly rng: Rng
  readonly gatewayFactory?: GatewayFactory
  readonly env?: Env
  readonly fs: Fs
  readonly git: Git
  readonly staticDir?: string | null
}

export interface App {
  readonly ctx: FeatureContext
  readonly hub: StreamHub
  readonly routeTable: readonly RouteDescription[]
  /** Fresh per start, so clients can tell a restarted daemon apart. */
  readonly incarnation: string
  readonly fetch: FetchHandler
  start(): Promise<void>
  shutdown(): Promise<void>
  close(): void
}

export class FeatureLoadError extends Error {
  readonly name = "FeatureLoadError"

  constructor(readonly file: string) {
    super(`feature module ${file} does not export register(ctx)`)
  }
}

function isFeatureModule(value: unknown): value is FeatureModule {
  return typeof value === "object" && value !== null && "register" in value && typeof value.register === "function"
}

async function packageVersion(): Promise<string> {
  const manifest: unknown = await Bun.file(PACKAGE_JSON).json()
  if (!isPlainObject(manifest) || typeof manifest.version !== "string") {
    throw new TypeError("packages/daemon/package.json has no version")
  }
  return manifest.version
}

async function registerFeatures(ctx: FeatureContext): Promise<void> {
  const files = [...new Bun.Glob("*.ts").scanSync({ cwd: FEATURES_DIR })].sort()
  for (const file of files) {
    const module: unknown = await import(join(FEATURES_DIR, file))
    if (!isFeatureModule(module)) throw new FeatureLoadError(file)
    await module.register(ctx)
  }
}

export async function createApp(options: AppOptions): Promise<App> {
  const { loaded, clock, rng } = options
  const db = openDb(loaded.home.databaseFile)
  const services = new Services()
  try {
    migrate(db)
    const incarnation = ulid(rng, clock.now())
    db.query("UPDATE meta SET value = ? WHERE key = 'incarnation'").run(incarnation)
    const ledger = new EventLedger(db)
    const repos = createRepositories(db, ledger)
    const router = new Router()
    const ctx: FeatureContext = {
      config: loaded.config,
      secrets: loaded.secrets,
      home: loaded.home,
      env: options.env ?? process.env,
      db,
      repos,
      ledger,
      clock,
      rng,
      ...(options.gatewayFactory === undefined ? {} : { gatewayFactory: options.gatewayFactory }),
      fs: options.fs,
      git: options.git,
      services,
      feed: createEventFeed(db, ledger),
      idempotency: createIdempotency({ repository: repos.idempotency, clock, ttlMs: loaded.config.limits.idempotencyTtlMs }),
      addRoute: (route) => router.add(route),
    }
    const hub = createStreamHub({
      feed: ctx.feed,
      ledger,
      clock,
      rng,
      services,
      maxFrames: loaded.config.limits.sseSubscriberMaxFrames,
      maxBytes: loaded.config.limits.sseSubscriberMaxBytes,
      incarnation,
    })
    for (const route of coreRoutes({ ctx, hub, version: await packageVersion(), incarnation })) router.add(route)
    await registerFeatures(ctx)
    services.require(GUARD)
    const staticDir = options.staticDir === undefined ? DEFAULT_STATIC_DIR : options.staticDir
    let closed = false
    const close = (): void => {
      if (closed) return
      closed = true
      services.get(SCHEDULER)?.stop()
      services.get(RUNS)?.stop()
      hub.closeAll()
      db.close()
    }
    return {
      ctx,
      hub,
      incarnation,
      routeTable: router.describe(),
      fetch: createHttpHandler({ router, services, staticDir }),
      async start() {
        const loops = services.get(LOOP_ENGINE)
        await loops?.recover()
        await services.require(RUNS).recover()
        await loops?.recover()
        await services.require(OMO).start()
        await loops?.tick(clock.now())
        services.require(RUNS).start()
        services.require(SCHEDULER).start()
      },
      async shutdown() {
        services.get(SCHEDULER)?.stop()
        services.get(RUNS)?.stop()
        try {
          await services.get(OMO)?.stop()
        } finally {
          close()
        }
      },
      close,
    }
  } catch (error) {
    try {
      await services.get(OMO)?.stop()
    } finally {
      db.close()
    }
    throw error
  }
}
