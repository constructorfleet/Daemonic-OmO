import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { EmptyState } from "../components/empty-state"
import { ScheduleForm } from "../features/automation/schedule-form"
import { SchedulePreview } from "../features/automation/schedule-preview"
import { formatScheduleTime } from "../features/automation/schedule-time"
import { useAutomationStream } from "../features/automation/use-automation-stream"
import { createApiClient } from "../lib/api"
import type { Project } from "../lib/api"
import type { Run, Schedule, ScheduleTrigger } from "../lib/automation-model"
import { errorMessage } from "../lib/automation-model"
import { isRecord } from "../lib/api-model"

const api = createApiClient()

export const Route = createFileRoute("/schedules")({
  component: SchedulesPage,
})

function triggerSummary(schedule: Schedule): string {
  switch (schedule.trigger.kind) {
    case "cron":
      return `${schedule.trigger.expr} · ${schedule.trigger.tz}`
    case "interval":
      return `Every ${schedule.trigger.everyMs / 60_000} minutes`
    case "once":
      return `Once · ${formatScheduleTime(schedule.trigger.at)}`
    default: {
      const unreachable: never = schedule.trigger
      throw new TypeError(`Unexpected trigger: ${JSON.stringify(unreachable)}`)
    }
  }
}

function outcomeLabel(run: Run): string {
  if (!isRecord(run.outcome)) return run.state
  const kind = run.outcome["kind"]
  if (kind === "failed" && typeof run.outcome["reason"] === "string") return `Failed · ${run.outcome["reason"]}`
  if (kind === "skipped" && typeof run.outcome["reason"] === "string") return `Skipped · ${run.outcome["reason"]}`
  return typeof kind === "string" ? kind : run.state
}

function SchedulesPage() {
  const queryClient = useQueryClient()
  useAutomationStream(queryClient)
  const [requestedProjectId, setRequestedProjectId] = useState("")
  const [requestedScheduleId, setRequestedScheduleId] = useState("")
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [draftTrigger, setDraftTrigger] = useState<ScheduleTrigger | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => api.listProjects(false) })
  const projects = projectsQuery.data?.items.filter((item): item is Project => !("registered" in item)) ?? []
  const projectId = requestedProjectId || projects[0]?.id || ""
  const schedulesQuery = useQuery({
    queryKey: ["schedules", projectId],
    queryFn: () => api.automation.listSchedules(projectId),
    enabled: projectId.length > 0,
  })
  const schedules = schedulesQuery.data ?? []
  const scheduleId = requestedScheduleId || schedules[0]?.id || ""
  const selected = schedules.find((schedule) => schedule.id === scheduleId) ?? schedules[0]
  const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const previewTimeZone = selected?.trigger.kind === "cron" ? selected.trigger.tz : localTimeZone
  const previewQuery = useQuery({
    queryKey: ["schedule-preview", selected?.id],
    queryFn: () => api.automation.previewSchedule(selected?.id ?? ""),
    enabled: selected !== undefined,
  })
  const draftPreviewQuery = useQuery({
    queryKey: ["schedule-draft-preview", projectId, draftTrigger],
    queryFn: () => {
      if (draftTrigger === null) throw new TypeError("A schedule trigger is required for draft preview")
      return api.automation.previewScheduleDraft(projectId, draftTrigger)
    },
    enabled: projectId.length > 0 && (selected === undefined || creating || editing) && draftTrigger !== null,
  })
  const draftPreviewTimeZone = draftTrigger?.kind === "cron" ? draftTrigger.tz : localTimeZone
  const runsQuery = useQuery({
    queryKey: ["automation-runs", projectId],
    queryFn: () => api.automation.listRuns(projectId),
    enabled: projectId.length > 0,
  })
  const eventsQuery = useQuery({
    queryKey: ["schedule-events"],
    queryFn: () => api.automation.listScheduleEvents(),
    enabled: projectId.length > 0,
  })
  const history = (runsQuery.data ?? []).filter((run) => run.scheduleId === selected?.id)
  const skipped = (eventsQuery.data ?? []).filter((event) => event.entityId === selected?.id)

  function created(schedule: Schedule): void {
    setRequestedScheduleId(schedule.id)
    setCreating(false)
    setEditing(false)
    setDraftTrigger(null)
    void queryClient.invalidateQueries({ queryKey: ["schedules", projectId] })
    void queryClient.invalidateQueries({ queryKey: ["automation-runs", projectId] })
    void queryClient.invalidateQueries({ queryKey: ["schedule-preview", schedule.id] })
  }

  function selectSchedule(schedule: Schedule): void {
    setRequestedScheduleId(schedule.id)
    setCreating(false)
    setEditing(false)
    setDraftTrigger(null)
  }

  async function runAction(action: () => Promise<unknown>, success: string): Promise<void> {
    setActionError(null)
    setNotice(null)
    try {
      await action()
      setNotice(success)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["schedules", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["automation-runs", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["schedule-events"] }),
        queryClient.invalidateQueries({ queryKey: ["schedule-preview", scheduleId] }),
      ])
    } catch (error) {
      if (!(error instanceof Error)) throw error
      setActionError(errorMessage(error))
    }
  }

  return (
    <section className="mt-8 grid gap-8" aria-label="Schedules">
      {projectsQuery.isPending && <p role="status" className="text-sm text-muted">Loading projects…</p>}
      {projectsQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(projectsQuery.error)}</p>}
      {!projectsQuery.isPending && projects.length === 0 && (
        <EmptyState description="Schedules need an active project." nextStep="Register a Git project to create a schedule." />
      )}
      {projects.length > 0 && (
        <>
          <label className="grid max-w-xl gap-2 text-sm text-heading">
            Project
            <select
              className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
              aria-label="Project"
              value={projectId}
              onChange={(event) => { setRequestedProjectId(event.currentTarget.value); setRequestedScheduleId(""); setEditing(false); setCreating(false); setDraftTrigger(null) }}
            >
              {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </label>
          <div className="grid gap-8 lg:grid-cols-[minmax(15rem,0.7fr)_minmax(0,1.3fr)]">
            <section className="grid content-start gap-4" aria-labelledby="schedule-list-heading">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="schedule-list-heading">Schedules</h2>
                <button className={`min-h-11 rounded-[var(--radius-control)] px-4 ${selected !== undefined && !editing && !creating ? "bg-accent font-semibold text-panel hover:brightness-95" : "border border-control-edge text-heading hover:bg-selection"}`} type="button" onClick={() => { setCreating(true); setEditing(false); setDraftTrigger(null) }}>
                  Create schedule
                </button>
              </div>
              {schedulesQuery.isPending && <p role="status" className="text-sm text-muted">Loading schedules…</p>}
              {schedulesQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(schedulesQuery.error)}</p>}
              {schedules.map((schedule) => {
                const lastRun = runsQuery.data?.find((run) => run.scheduleId === schedule.id)
                const isSelected = selected?.id === schedule.id
                const nextTimeZone = schedule.trigger.kind === "cron" ? schedule.trigger.tz : undefined
                return (
                  <button
                    className={`grid min-h-11 w-full gap-1 rounded-[var(--radius-control)] px-3 py-3 text-left ${isSelected ? "bg-selection text-heading" : "border-b border-hairline text-text hover:bg-surface"}`}
                    type="button"
                    aria-pressed={isSelected}
                    key={schedule.id}
                    onClick={() => selectSchedule(schedule)}
                  >
                    <span className="font-semibold">{schedule.name}</span>
                    <span className={`text-sm ${isSelected ? "text-text" : "text-muted"}`}>{triggerSummary(schedule)}</span>
                    <span className={`text-sm ${isSelected ? "text-text" : "text-muted"}`}>{schedule.state} · next {schedule.nextFireAt === null ? "No upcoming fire" : formatScheduleTime(schedule.nextFireAt, nextTimeZone)}</span>
                    <span className={`text-sm ${isSelected ? "text-text" : "text-muted"}`}>Last result: {lastRun === undefined ? "None" : outcomeLabel(lastRun)}</span>
                  </button>
                )
              })}
              {!schedulesQuery.isPending && schedules.length === 0 && (
                <p className="max-w-prose text-sm text-muted">No schedules for this project yet. Create one to see its server-generated fire preview.</p>
              )}
            </section>

            <section className="grid content-start gap-6" aria-label="Schedule details">
              {selected === undefined || creating ? (
                <div className="grid gap-6">
                  <ScheduleForm
                    projectId={projectId}
                    api={api.automation}
                    previewError={draftPreviewQuery.error}
                    onTriggerChange={setDraftTrigger}
                    onCreated={created}
                  />
                  <SchedulePreview items={draftPreviewQuery.data} pending={draftPreviewQuery.isFetching} error={draftPreviewQuery.error} timeZone={draftPreviewTimeZone} />
                </div>
              ) : selected !== undefined && editing ? (
                <div className="grid gap-6">
                  <ScheduleForm
                    key={`${selected.id}-${selected.revision}`}
                    projectId={projectId}
                    api={api.automation}
                    schedule={selected}
                    previewError={draftPreviewQuery.error}
                    onTriggerChange={setDraftTrigger}
                    onCreated={created}
                  />
                  <SchedulePreview items={draftPreviewQuery.data} pending={draftPreviewQuery.isFetching} error={draftPreviewQuery.error} timeZone={draftPreviewTimeZone} />
                </div>
              ) : selected !== undefined ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
                    <div className="grid gap-2">
                      <h2>{selected.name}</h2>
                      <p className="max-w-prose text-sm text-muted">{triggerSummary(selected)}</p>
                      <p className="text-sm text-muted">Target: {selected.target.kind} · {selected.overlap} overlap · {selected.misfire} misfire</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selected.state === "active" ? (
                        <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-3 hover:bg-selection" type="button" onClick={() => void runAction(() => api.automation.pauseSchedule(selected.id), "Schedule paused")}>Pause</button>
                      ) : selected.state === "paused" ? (
                        <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-3 hover:bg-selection" type="button" onClick={() => void runAction(() => api.automation.resumeSchedule(selected.id), "Schedule resumed")}>Resume</button>
                      ) : null}
                      <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-3 hover:bg-selection" type="button" onClick={() => { setDraftTrigger(selected.trigger); setEditing(true) }}>Edit</button>
                      <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-3 hover:bg-selection disabled:cursor-not-allowed disabled:border-hairline disabled:text-muted" type="button" disabled={selected.state !== "active"} onClick={() => void runAction(() => api.automation.fireSchedule(selected.id), "Fire requested")}>Fire now</button>
                    </div>
                  </div>
                  {actionError !== null && <p role="alert" className="max-w-prose text-sm text-error">{actionError}</p>}
                  {notice !== null && <p role="status" className="max-w-prose text-sm text-success">{notice}</p>}
                  {selected.errorReason !== undefined && <p role="alert" className="max-w-prose text-sm text-error">{selected.errorReason}</p>}
                  <SchedulePreview items={previewQuery.data} pending={previewQuery.isPending} error={previewQuery.error} timeZone={previewTimeZone} />
                  <section className="grid gap-3" aria-labelledby="schedule-history-heading">
                    <h3 id="schedule-history-heading" className="text-base font-semibold text-heading">History</h3>
                    {history.map((run) => (
                      <article className="grid gap-1 border-b border-hairline py-3 text-sm" key={run.id} data-testid="schedule-run">
                        <p className="m-0 text-heading">{outcomeLabel(run)} · {formatScheduleTime(run.createdAt)}</p>
                        {run.errorDetail !== undefined && <p className="m-0 text-error">{run.errorDetail}</p>}
                      </article>
                    ))}
                    {skipped.map((event, index) => (
                      <article className="grid gap-1 border-b border-hairline py-3 text-sm" key={`${event.at}-${index}`}>
                        <p className="m-0 text-tool">Slots skipped · {formatScheduleTime(event.at)}</p>
                        <p className="m-0 text-muted">{String(event.data["count"] ?? 0)} · {String(event.data["reason"] ?? "unknown reason")}</p>
                      </article>
                    ))}
                    {runsQuery.isPending && <p role="status" className="text-sm text-muted">Loading run history…</p>}
                    {eventsQuery.error !== null && <p role="alert" className="text-sm text-error">{errorMessage(eventsQuery.error)}</p>}
                    {!runsQuery.isPending && history.length === 0 && skipped.length === 0 && <p className="text-sm text-muted">No fires or skipped slots recorded yet.</p>}
                  </section>
                </>
              ) : null}
            </section>
          </div>
        </>
      )}
    </section>
  )
}
