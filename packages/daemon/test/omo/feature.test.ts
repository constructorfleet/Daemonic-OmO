import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createApp, type App } from "../../src/app"
import { loadConfig } from "../../src/config"
import { ulid } from "../../src/core/ids"
import type { User } from "../../src/core/types"
import { OMO, type OmoFeature } from "../../src/features/omo"
import { COMPAT_META_KEY, readCompatReport } from "../../src/omo/compat"
import { FakeClock, FakeGit, SeededRng } from "../support/fakes"
import { PARENT_ENV, STUB_OMO, stubInstall, type StubInstall } from "./support"

let install: StubInstall
let clock: FakeClock
let app: App | undefined

beforeEach(async () => {
  install = await stubInstall()
  clock = new FakeClock({ wallMs: Date.parse("2026-11-25T09:00:00.000Z") })
})

afterEach(async () => {
  await app?.shutdown()
  app = undefined
  await install.dispose()
})

type StartedFeature = {
  readonly app: App
  readonly feature: OmoFeature
  readonly user: User
}

async function start(pluginRoot = install.pluginRoot): Promise<StartedFeature> {
  const home = join(install.root, "home")
  await mkdir(home, { recursive: true })
  await writeFile(join(home, "config.jsonc"), JSON.stringify({
    users: { bootstrapAdmin: { agentDir: install.agentDir } },
  }))
  const rng = new SeededRng(7)
  const loaded = await loadConfig({
    env: PARENT_ENV,
    home,
    homeDir: install.root,
    rng,
    resolveOmo: () => ({ bin: STUB_OMO, pluginRoot }),
  })
  app = await createApp({
    loaded,
    clock,
    rng,
    fs: install.fs,
    git: new FakeGit(),
    env: PARENT_ENV,
    staticDir: null,
  })
  const now = new Date(clock.now()).toISOString()
  const user: User = {
    id: ulid(rng, clock.now()),
    oidcIssuer: "https://issuer.test",
    oidcSub: "member-1",
    email: "member@example.test",
    name: "Member",
    role: "member",
    agentDir: install.agentDir,
    allowedRoots: [],
    settings: {},
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  }
  app.ctx.repos.users.put(user)
  return { app, feature: app.ctx.services.require(OMO), user }
}

const compatEvents = ({ app: target }: StartedFeature) =>
  target.ctx.ledger.readAfter(0, 100).filter((event) => event.type === "daemon.compat")

describe("omo feature", () => {
  test("start probes each agent dir once, stores the CompatReport in meta and emits daemon.compat to each user", async () => {
    const started = await start()
    const report = await started.feature.start()
    expect(report.checks.every((check) => check.ok)).toBe(true)
    expect(started.feature.compat()).toEqual(report)
    expect(readCompatReport(started.app.ctx.db)).toEqual(report)
    expect(started.app.ctx.db.query<{ key: string }, [string]>("SELECT key FROM meta WHERE key = ?").get(COMPAT_META_KEY)).toEqual({ key: COMPAT_META_KEY })
    expect(compatEvents(started).map((event) => [event.userId, event.entityKind, event.entityId, event.data])).toEqual([[started.user.id, "daemon", "compat", report]])
  })

  test("a plugin root whose SDK cannot load stores a degraded report naming sdk.load", async () => {
    const started = await start(join(install.root, "missing-plugin"))
    const report = await started.feature.start()
    expect(report.checks.find((check) => check.name === "sdk.load")).toMatchObject({ ok: false, agentDir: install.agentDir })
    expect(readCompatReport(started.app.ctx.db)?.checks.find((check) => check.name === "sdk.load")?.ok).toBe(false)
  })

  test("an omo-ai version change seen by a gateway call re-runs the probe and emits a new daemon.compat", async () => {
    const started = await start()
    await started.feature.start()
    await install.setVersion("5.1.100")
    await install.touch("stub-omo-version", "omo 5.1.100 (engine: senpi stub)\n")

    const listed = await started.feature.gatewayFor(install.agentDir).list()
    expect(listed.kind).toBe("ok")
    expect(compatEvents(started).map((event) => event.data.omoVersion)).toEqual(["5.1.79", "5.1.100"])
    expect(started.feature.compat()?.omoVersion).toBe("5.1.100")
  })
})
