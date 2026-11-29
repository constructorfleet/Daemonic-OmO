import type { GatewayResult, ThreadSnapshot } from "../core/ports"
import type { RunId, ThreadId } from "../core/types"
import { auditRun } from "./audit"
import { armRun, expireRun, finishRun, loseRun, requireProject, settleRun, startRun, type EngineCore } from "./lifecycle"
import { orphanChildren } from "./termination"
import { endsWithAssistant, findSessionFile, transcriptContainsSince } from "./session-files"

/** Engine input that releases an `unattended` hold when the session already holds the run prompt. */
export const RESUME_TEXT = "Resume the interrupted task."

export class RunRecoveryError extends Error {
  readonly name = "RunRecoveryError"

  constructor(readonly runId: RunId, readonly step: string, readonly detail: string) {
    super(`run ${runId}: recovery ${step} failed: ${detail}`)
  }
}

type Listing = ReadonlyMap<string, ReadonlyMap<ThreadId, ThreadSnapshot> | null>

async function listThreads(core: EngineCore, agentDirs: ReadonlySet<string>): Promise<Listing> {
  const entries = await Promise.all([...agentDirs].map(async (agentDir) => {
    const listed: GatewayResult<readonly ThreadSnapshot[]> = await core.gatewayForAgentDir(agentDir).list({ allScope: true })
    return [
      agentDir,
      listed.kind === "ok" ? new Map(listed.value.map((snapshot) => [snapshot.thread, snapshot])) : null,
    ] as const
  }))
  return new Map(entries)
}

/**
 * After an operator restart a restored session is held `unattended` and an SDK send runs no turn (FINDINGS
 * assertion 7). The hold is released with engine input: the run prompt when the transcript does not hold it
 * yet, otherwise RESUME_TEXT, so the prompt is never delivered twice; then the run's model is re-applied
 * because the restore reverts it.
 */
async function releaseHold(core: EngineCore, id: RunId): Promise<void> {
  const run = core.records.require(id)
  if (run.state !== "active" || run.threadId === undefined) return
  const project = requireProject(core, run)
  const gateway = core.gatewayForAgentDir(project.agentDir)
  const state = await gateway.sessionState(run.threadId)
  if (state.kind === "error" || !state.value.held) return
  const file = run.sessionFile ?? await findSessionFile(core.fs, project.agentDir, run.threadId)
  const delivered = file !== null && await transcriptContainsSince(core.fs, {
    file,
    text: run.spec.prompt,
    baseline: run.transcriptBaselineBytes ?? 0,
    maxBytes: core.readBytes,
  })
  const text = delivered ? RESUME_TEXT : run.spec.prompt
  const released = await gateway.releaseHold(run.threadId, text)
  if (released.kind === "error") {
    core.report(new RunRecoveryError(id, "releaseHold", `${released.code}: ${released.message}`))
    return
  }
  auditRun(core.audit, { action: "run.hold_release", run, text, detail: { disposition: released.value.disposition, promptDelivered: delivered } })
  if (run.spec.model === undefined) return
  const remodeled = await gateway.setModel({ thread: run.threadId, model: run.spec.model })
  if (remodeled.kind === "error") core.report(new RunRecoveryError(id, "setModel", `${remodeled.code}: ${remodeled.message}`))
}

async function recoverActive(core: EngineCore, id: RunId, listing: Listing): Promise<void> {
  const run = core.records.require(id)
  if (run.state !== "active" || run.threadId === undefined) return
  const project = requireProject(core, run)
  const threads = listing.get(project.agentDir) ?? null
  if (threads !== null && !threads.has(run.threadId)) {
    loseRun(core, run)
    return
  }
  await releaseHold(core, id)
  await armRun(core, core.records.require(id))
}

/**
 * Daemon start: `creating` calls `create` again under the same key (it reopens the thread; a prompt inside
 * create is not redelivered), `active` is reconciled with `list` (missing -> lost, never respawned),
 * `settled`/`evaluating` are evaluated again, held sessions are released, and threads the daemon had closed
 * that the restore lists again are closed again.
 */
export async function recoverRuns(core: EngineCore): Promise<void> {
  const agentDirs = new Set([
    ...core.repos.users.list().map((user) => user.agentDir),
    ...core.repos.projects.listAll().map((project) => project.agentDir),
  ])
  const listing = await listThreads(core, agentDirs)
  for (const run of core.records.unfinished()) {
    switch (run.state) {
      case "creating":
        await core.serial(run.id, async () => {
          await startRun(core, run.id)
          await releaseHold(core, run.id)
        })
        break
      case "active":
        await core.serial(run.id, () => recoverActive(core, run.id, listing))
        break
      case "settled":
      case "evaluating":
        await core.serial(run.id, () => finishRun(core, run.id))
        break
      case "queued":
      case "closed":
      case "kept":
        break
      default:
        throw new TypeError(`unexpected run state: ${JSON.stringify(run.state)}`)
    }
  }
  await recloseResurrected(core, listing)
  core.requestDispatch()
}

async function recloseResurrected(core: EngineCore, listings: Listing): Promise<void> {
  const reclosed = new Set<RunId>()
  for (const [agentDir, listing] of listings) {
    if (listing === null) continue
    const live = [...listing.values()].filter((snapshot) => snapshot.state !== "inactive").map((snapshot) => snapshot.thread)
    for (const run of core.records.closedOnThreads(live)) {
      const project = core.repos.projects.get(run.projectId)
      if (project === null || project.agentDir !== agentDir || reclosed.has(run.id)) continue
      reclosed.add(run.id)
      await core.serial(run.id, () => recloseClosedRun(core, run.id))
    }
  }
}

async function recloseClosedRun(core: EngineCore, id: RunId): Promise<void> {
  const run = core.records.require(id)
  if (run.state !== "closed" || run.threadId === undefined || core.records.activeByThread(run.threadId) !== null) return
  const project = requireProject(core, run)
  const pending = run.closePending === true ? run : core.records.patch(run, { closePending: true })
  const closed = await core.gatewayForAgentDir(project.agentDir).close({
    thread: pending.threadId ?? run.threadId,
    graceful: true,
    waitMs: core.waits.unattendedCloseMs,
  })
  if (closed.kind === "error" || (!closed.value.closed && closed.value.reason !== "not_live")) {
    const detail = closed.kind === "error" ? `${closed.code}: ${closed.message}` : `close answered ${closed.value.reason}`
    core.report(new RunRecoveryError(id, "reclose", detail))
    return
  }
  core.records.patch(core.records.require(id), { closePending: false })
  core.requestDispatch()
}

async function superviseActive(core: EngineCore, id: RunId, listing: Listing): Promise<void> {
  const run = core.records.require(id)
  if (run.state !== "active" || run.threadId === undefined) return
  if (core.clock.now() >= Date.parse(run.activeAt ?? run.updatedAt) + run.spec.timeoutMs) {
    await expireRun(core, id)
    return
  }
  const project = requireProject(core, run)
  const threads = listing.get(project.agentDir) ?? null
  const snapshot = threads?.get(run.threadId)
  if (threads !== null && snapshot === undefined) {
    loseRun(core, run)
    return
  }
  const file = run.sessionFile ?? await findSessionFile(core.fs, project.agentDir, run.threadId)
  if (file === null) return
  const current = run.sessionFile === undefined ? core.records.patch(run, { sessionFile: file }) : run
  if (snapshot?.state === "idle" && await endsWithAssistant(core.fs, {
    file,
    baseline: current.transcriptBaselineBytes ?? 0,
    maxBytes: core.readBytes,
  })) {
    await settleRun(core, current.id, { kind: "succeeded" })
  }
}

/**
 * The periodic pass: the idle-plus-final-assistant completion fallback, overdue timeouts (a timeout whose stop
 * was refused is retried here), threads that vanished, and orphan children that settled since the close.
 */
export async function superviseRuns(core: EngineCore): Promise<void> {
  const active = core.records.unfinished().filter((run) => run.state === "active")
  if (active.length > 0) {
    const agentDirs = new Set(active.map((run) => requireProject(core, run).agentDir))
    const listing = await listThreads(core, agentDirs)
    for (const run of active) await core.serial(run.id, () => superviseActive(core, run.id, listing))
  }
  const evaluating = core.records.unfinished().filter((run) => run.state === "evaluating")
  for (const run of evaluating) await core.serial(run.id, () => finishRun(core, run.id))
  for (const run of core.records.closedWithPendingClose()) {
    await core.serial(run.id, () => recloseClosedRun(core, run.id))
  }
  for (const run of core.records.withOrphans()) {
    await core.serial(run.id, async () => {
      const latest = core.records.require(run.id)
      const orphans = orphanChildren(latest, requireProject(core, latest))
      if (orphans.length !== latest.orphanChildren.length) core.records.patch(latest, { orphanChildren: orphans })
    })
  }
}
