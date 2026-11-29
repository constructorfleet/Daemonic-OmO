import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { EmptyState } from "../components/empty-state"
import { LoopForm } from "../features/automation/loop-form"
import { useAutomationStream } from "../features/automation/use-automation-stream"
import { createApiClient } from "../lib/api"
import type { Project } from "../lib/api"
import type { Loop, Run } from "../lib/automation-model"
import { errorMessage } from "../lib/automation-model"

const api = createApiClient()
const terminalStates = ["succeeded", "blocked", "exhausted", "failed", "cancelled"] as const

export const Route = createFileRoute("/loops")({
  component: LoopsPage,
})

function formatTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "Not scheduled"
  const date = typeof value === "number" ? new Date(value) : new Date(value)
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date)
}

function duration(run: Run): string {
  if (run.activeAt === undefined) return "Not started"
  const start = Date.parse(run.activeAt)
  const end = run.settledAt === undefined ? Date.now() : Date.parse(run.settledAt)
  const seconds = Math.max(0, Math.floor((end - start) / 1000))
  return seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)} min ${seconds % 60} sec`
}

function markerRun(run: Run, loop: Loop): string | null {
  if (!loop.doneWhen.some((predicate) => predicate.kind === "marker")) return null
  if (loop.state === "succeeded" && run.iteration === loop.iteration) return "Marker found"
  if (run.state === "closed" || run.state === "kept") return "No completion marker"
  return "Not evaluated"
}

function stopReason(loop: Loop): string {
  if (loop.stopReason !== undefined) return loop.stopReason
  switch (loop.state) {
    case "succeeded":
      return "Done predicate satisfied"
    case "blocked":
      return "Done predicate blocked"
    case "exhausted":
      return "Budget exhausted"
    case "failed":
      return "Loop failed"
    case "cancelled":
      return "Loop cancelled"
    case "pending":
      return "Waiting for first iteration"
    case "running":
      return "Loop is running"
    case "waiting":
      return "Waiting for next iteration"
    case "cancelling":
      return "Cancellation in progress"
    default: {
      const unreachable: never = loop.state
      throw new TypeError(`Unexpected loop state: ${unreachable}`)
    }
  }
}

function LoopsPage() {
  const queryClient = useQueryClient()
  useAutomationStream(queryClient)
  const [requestedProjectId, setRequestedProjectId] = useState("")
  const [requestedLoopId, setRequestedLoopId] = useState("")
  const [creating, setCreating] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects(false) })
  const projects = projectsQuery.data?.items.filter((item): item is Project => !("registered" in item)) ?? []
  const projectId = requestedProjectId || projects[0]?.id || ""
  const loopsQuery = useQuery({
    queryKey: ["loops", projectId],
    queryFn: () => api.automation.listLoops(projectId),
    enabled: projectId.length > 0,
  })
  const loops = loopsQuery.data ?? []
  const loopId = requestedLoopId || loops[0]?.id || ""
  const selected = loops.find((loop) => loop.id === loopId) ?? loops[0]
  const runsQuery = useQuery({
    queryKey: ["automation-runs", projectId],
    queryFn: () => api.automation.listRuns(projectId),
    enabled: projectId.length > 0,
  })
  const iterations = [...(runsQuery.data ?? [])
    .filter((run) => run.loopId === selected?.id)
  ].sort((left, right) => (left.iteration ?? 0) - (right.iteration ?? 0))
  const elapsedMs = selected?.startedAt === undefined
    ? 0
    : Math.max(0, Date.now() - Date.parse(selected.startedAt))
  const remainingWall = selected?.maxWallMs === undefined ? null : Math.max(0, selected.maxWallMs - elapsedMs)

  async function cancelLoop(loop: Loop): Promise<void> {
    setActionError(null)
    setNotice(null)
    try {
      await api.automation.cancelLoop(loop.id)
      setNotice("Loop cancelled")
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["loops", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["automation-runs", projectId] }),
      ])
    } catch (error) {
      if (!(error instanceof Error)) throw error
      setActionError(errorMessage(error))
    }
  }

  return (
    <section className="mt-8 grid gap-8" aria-label="Loops">
      {projectsQuery.isPending && <p role="status" className="text-sm text-muted">Loading projects…</p>}
      {projectsQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(projectsQuery.error)}</p>}
      {!projectsQuery.isPending && projects.length === 0 && (
        <EmptyState description="Loops need an active project." nextStep="Register a Git project to create a loop." />
      )}
      {projects.length > 0 && (
        <>
          <label className="grid max-w-xl gap-2 text-sm text-heading">
            Project
            <select
              className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
              aria-label="Project"
              value={projectId}
              onChange={(event) => { setRequestedProjectId(event.currentTarget.value); setRequestedLoopId(""); setCreating(false) }}
            >
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <div className="grid gap-8 lg:grid-cols-[minmax(15rem,0.7fr)_minmax(0,1.3fr)]">
            <section className="grid content-start gap-4" aria-labelledby="loop-list-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="loop-list-heading">Loops</h2>
                <button className={`min-h-11 rounded-[var(--radius-control)] px-4 ${selected !== undefined && !creating ? "bg-accent font-semibold text-panel hover:brightness-95" : "border border-control-edge text-heading hover:bg-selection"}`} type="button" onClick={() => setCreating(true)}>
                  Create loop
                </button>
              </div>
              {loopsQuery.isPending && <p role="status" className="text-sm text-muted">Loading loops…</p>}
              {loopsQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(loopsQuery.error)}</p>}
              {loops.map((loop) => (
                <button
                  className={`grid min-h-11 w-full gap-1 rounded-[var(--radius-control)] px-3 py-3 text-left ${selected?.id === loop.id && !creating ? "bg-selection text-heading" : "border-b border-hairline text-text hover:bg-surface"}`}
                  type="button"
                  aria-pressed={selected?.id === loop.id && !creating}
                  key={loop.id}
                  onClick={() => { setRequestedLoopId(loop.id); setCreating(false) }}
                >
                  <span className="font-semibold">Iteration {loop.iteration} · {loop.state}</span>
                  <span className={`text-sm ${selected?.id === loop.id && !creating ? "text-text" : "text-muted"}`}>
                    {loop.stopReason ?? (loop.nextIterationAt === null ? "No next iteration" : `Next ${formatTime(loop.nextIterationAt)}`)}
                  </span>
                </button>
              ))}
              {!loopsQuery.isPending && loops.length === 0 && <p className="max-w-prose text-sm text-muted">No loops for this project yet.</p>}
            </section>
            <section className="grid content-start gap-6" aria-label="Loop details">
              {creating || selected === undefined ? (
                <LoopForm
                  projectId={projectId}
                  api={api.automation}
                  onCreated={(loop) => {
                    setRequestedLoopId(loop.id)
                    setCreating(false)
                    setNotice("Loop created")
                    void queryClient.invalidateQueries({ queryKey: ["loops", projectId] })
                    void queryClient.invalidateQueries({ queryKey: ["automation-runs", projectId] })
                  }}
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
                    <div className="grid gap-2">
                      <h2>Loop · {selected.state}</h2>
                      <p className="max-w-prose text-sm text-muted">Stop reason: {stopReason(selected)}</p>
                    </div>
                    {!terminalStates.some((state) => state === selected.state) && (
                      <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 hover:bg-selection" type="button" onClick={() => void cancelLoop(selected)}>Cancel loop</button>
                    )}
                  </div>
                  {actionError !== null && <p role="alert" className="max-w-prose text-sm text-error">{actionError}</p>}
                  {notice !== null && <p role="status" className="max-w-prose text-sm text-success">{notice}</p>}
                  <section className="grid gap-3" aria-labelledby="loop-budgets-heading">
                    <h3 id="loop-budgets-heading" className="text-base font-semibold text-heading">Remaining budgets</h3>
                    <p className="m-0 text-sm">Iterations: {Math.max(0, selected.maxIterations - selected.iteration)} of {selected.maxIterations} remaining</p>
                    <p className="m-0 text-sm">Wall time: {remainingWall === null ? "No limit returned" : `${Math.floor(remainingWall / 1000)} seconds remaining`}</p>
                    <p className="m-0 text-sm">Consecutive failures: {Math.max(0, selected.maxConsecutiveFailures - selected.consecutiveFailures)} of {selected.maxConsecutiveFailures} remaining</p>
                  </section>
                  <section className="grid gap-3" aria-labelledby="iteration-timeline-heading">
                    <h3 id="iteration-timeline-heading" className="text-base font-semibold text-heading">Iteration timeline</h3>
                    {iterations.map((run) => (
                      <article className="grid gap-2 border-b border-hairline py-3" key={run.id} data-testid="loop-iteration" data-iteration={run.iteration}>
                        <div className="flex flex-wrap justify-between gap-2">
                          <p className="m-0 font-semibold text-heading">Iteration {run.iteration} · {run.state}</p>
                          <p className="m-0 text-sm tabular-nums text-muted">{duration(run)}</p>
                        </div>
                        <p className="m-0 text-sm text-muted">Done-check output: {run.errorDetail ?? "No failure detail recorded"}</p>
                        {markerRun(run, selected) !== null && <p className="m-0 text-sm text-muted">{markerRun(run, selected)}</p>}
                      </article>
                    ))}
                    {runsQuery.isPending && <p role="status" className="text-sm text-muted">Loading iteration history…</p>}
                    {runsQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(runsQuery.error)}</p>}
                    {!runsQuery.isPending && iterations.length === 0 && <p className="text-sm text-muted">No iteration runs recorded yet.</p>}
                  </section>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  )
}
