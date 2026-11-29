import { expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createApp } from "../../src/app"
import { loadConfig } from "../../src/config"
import { PERMISSION_MODE, type Project, type Run, type User } from "../../src/core/types"
import { ulid } from "../../src/core/ids"
import { RUNS } from "../../src/runs/engine"
import { SCHEDULES } from "../../src/scheduler/service"
import { SCHEDULER } from "../../src/scheduler/scheduler"
import { FakeClock, FakeGateway, FakeGit, SeededRng } from "../support/fakes"
import { PARENT_ENV, STUB_OMO, stubInstall } from "../omo/support"

test("app startup reconciles a prior creating run before probing and scheduling", async () => {
  const install = await stubInstall()
  let app: Awaited<ReturnType<typeof createApp>> | undefined
  try {
    const home = join(install.root, "daemon-home")
    const cwd = join(install.root, "project")
    await mkdir(home, { recursive: true })
    await mkdir(cwd)
    await writeFile(join(home, "config.jsonc"), JSON.stringify({
      users: {
        defaultAgentDirRoot: join(install.root, "agents"),
        bootstrapAdmin: { agentDir: install.agentDir },
      },
    }))

    const clock = new FakeClock()
    const rng = new SeededRng(29)
    const loaded = await loadConfig({
      env: PARENT_ENV,
      home,
      homeDir: install.root,
      rng,
      resolveOmo: () => ({ bin: STUB_OMO, pluginRoot: install.pluginRoot }),
    })
    const gateway = new FakeGateway()
    const git = new FakeGit()
    git.addRepo(cwd)
    app = await createApp({
      loaded,
      clock,
      rng,
      gatewayFactory: () => gateway,
      fs: install.fs,
      git,
      env: PARENT_ENV,
      staticDir: null,
    })

    const at = new Date(clock.now()).toISOString()
    const user: User = {
      id: ulid(rng, clock.now()),
      oidcIssuer: "https://issuer.test",
      oidcSub: "startup-admin",
      email: "startup@example.test",
      name: "Startup admin",
      role: "admin",
      agentDir: install.agentDir,
      allowedRoots: [install.root],
      settings: {},
      createdAt: at,
      updatedAt: at,
      lastLoginAt: null,
    }
    const project: Project = {
      id: ulid(rng, clock.now()),
      userId: user.id,
      name: "startup project",
      cwd,
      agentDir: user.agentDir,
      stateDir: join(user.agentDir, "projects", "startup", "senpi-task"),
      settings: { fullAccessOptIn: false, maxRunning: 1, worktreeForAdhoc: false },
      state: "active",
      revision: 1,
      createdAt: at,
      updatedAt: at,
    }
    app.ctx.repos.users.put(user)
    app.ctx.repos.projects.put(project)

    const spec = { prompt: "recovery fixture prompt", timeoutMs: 60_000 }
    const run: Run = {
      id: ulid(rng, clock.now()),
      userId: user.id,
      projectId: project.id,
      fireKey: "adhoc:previous-incarnation",
      attempt: 1,
      name: "odm-previous-incarnation",
      spec,
      cwd,
      state: "creating",
      outcome: null,
      cancelRequested: false,
      orphanChildren: [],
      permissionMode: PERMISSION_MODE,
      createdAt: at,
      updatedAt: at,
      revision: 1,
    }
    app.ctx.repos.runs.put(run)
    const scheduled = app.ctx.services.require(SCHEDULES).create(project, {
      name: "startup due schedule",
      trigger: { kind: "once", at },
      target: { kind: "run", spec: { prompt: "scheduler fixture prompt", timeoutMs: 60_000 } },
    })

    expect(app.ctx.repos.runs.get(run.id)?.state).toBe("creating")

    await app.start()
    await app.ctx.services.require(SCHEDULER).idle()
    await app.ctx.services.require(RUNS).idle()

    const recovered = app.ctx.repos.runs.get(run.id)
    expect(recovered?.state).toBe("active")
    const recoveryKey = `${run.fireKey}:${run.attempt}`
    expect(gateway.createCalls.filter((call) => call.idempotencyKey === recoveryKey)).toHaveLength(1)
    expect(new Set(gateway.createCalls.map((call) => call.idempotencyKey)).size).toBe(2)

    const events = app.ctx.ledger.readAfter(0, 1_000)
    const recoveryEvent = events.find((event) =>
      event.type === "run.state_changed" && event.entityId === run.id && event.data.state === "active")
    const compatEvent = events.find((event) => event.type === "daemon.compat")
    const scheduledRunEvent = events.find((event) =>
      event.type === "run.state_changed" && event.data.scheduleId === scheduled.id)
    expect(recoveryEvent).toBeDefined()
    expect(compatEvent).toBeDefined()
    expect(scheduledRunEvent).toBeDefined()
    if (recoveryEvent === undefined || compatEvent === undefined || scheduledRunEvent === undefined) {
      throw new Error("startup lifecycle events were not written")
    }
    expect(recoveryEvent.seq).toBeLessThan(compatEvent.seq)
    expect(compatEvent.seq).toBeLessThan(scheduledRunEvent.seq)
  } finally {
    await app?.shutdown()
    await install.dispose()
  }
})
