import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { ApiError, createApiClient } from "../lib/api"
import { errorMessage } from "../lib/automation-model"
import type { OmoSchedule, OmoSchedules } from "../lib/automation-model"

const api = createApiClient()

export const Route = createFileRoute("/omo-schedules")({
  component: OmoSchedulesPage,
})

function formatTime(value: number | null): string {
  if (value === null) return "Not fired"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
}

function cadence(value: number | null): string {
  if (value === null) return "One time"
  return `Every ${Math.round(value / 60_000)} minutes`
}

function manualCommand(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  const command = error.details?.["manualCommand"]
  return typeof command === "string" ? command : null
}

function OmoScheduleRow({ schedule, primary, onCancel }: { readonly schedule: OmoSchedule; readonly primary: boolean; readonly onCancel: (schedule: OmoSchedule) => void }) {
  const [error, setError] = useState<unknown>(null)
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  const command = manualCommand(error)
  const transcriptHref = schedule.projectId === null
    ? null
    : `/sessions?${new URLSearchParams({ projectId: schedule.projectId, session: schedule.sessionId })}`

  async function cancel(): Promise<void> {
    setError(null)
    try {
      await api.automation.cancelOmoSchedule(schedule.id)
      onCancel(schedule)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(cause)
    }
  }

  async function copyCommand(): Promise<void> {
    if (command === null) return
    try {
      await navigator.clipboard.writeText(command)
      setCopyStatus("Command copied")
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setCopyStatus(errorMessage(cause))
    }
  }

  return (
    <article className="grid gap-3 border-b border-hairline py-5" data-testid="omo-schedule">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          <h3 className="break-words text-base font-semibold text-heading">{schedule.promptPreview}</h3>
          <p className="m-0 text-sm text-muted">{schedule.state} · due {formatTime(schedule.dueAt)} · {cadence(schedule.everyMs)}</p>
          <p className="m-0 text-sm text-muted">
            Fires: <span className="tabular-nums">{schedule.fireCount}</span> · last fired {schedule.lastFiredAt === undefined ? "Not provided by the API" : formatTime(schedule.lastFiredAt)}
          </p>
          <p className={`m-0 text-sm ${schedule.lastError !== null && schedule.lastError !== undefined ? "text-error" : "text-muted"}`}>
            Last result: {schedule.lastError === undefined ? "Not provided by the API" : schedule.lastError ?? "No error reported"}
          </p>
          {transcriptHref === null
            ? <p className="m-0 text-sm text-muted">Transcript project is not registered.</p>
            : <a className="min-h-11 w-fit content-center text-sm text-assistant underline" href={transcriptHref}>Open session transcript</a>}
        </div>
        {!schedule.cancelled && (
          <button
            className={`min-h-11 rounded-[var(--radius-control)] px-4 ${primary ? "border border-error text-error hover:bg-selection active:bg-surface" : "border border-control-edge hover:bg-selection active:bg-surface"}`}
            type="button"
            onClick={() => void cancel()}
          >
            Cancel
          </button>
        )}
      </div>
      {error !== null && (
        <div className="grid max-w-prose gap-2" role="alert">
          <p className="m-0 text-sm text-error">{errorMessage(error)}</p>
          {command !== null && (
            <div className="grid gap-2">
              <code className="select-text break-all rounded-[var(--radius-control)] bg-selection px-3 py-2 text-sm text-assistant">{command}</code>
              <button className="min-h-11 w-fit rounded-[var(--radius-control)] border border-control-edge px-3 hover:bg-selection" type="button" onClick={() => void copyCommand()}>Copy manual command</button>
              {copyStatus !== null && <p className="m-0 text-sm text-muted" role="status">{copyStatus}</p>}
            </div>
          )}
        </div>
      )}
    </article>
  )
}

function OmoSchedulesPage() {
  const queryClient = useQueryClient()
  const schedulesQuery = useQuery({
    queryKey: ["omo-schedules"],
    queryFn: () => api.automation.listOmoSchedules(),
  })
  const primaryScheduleId = schedulesQuery.data?.schedules.find((schedule) => !schedule.cancelled)?.id
  // omo drops a cancelled job from its listing, so the confirmation lives above the list, not in the row.
  const [notice, setNotice] = useState<string | null>(null)

  function canceled(schedule: OmoSchedule): void {
    setNotice(`Cancelled schedule: ${schedule.promptPreview}`)
    queryClient.setQueryData<OmoSchedules>(["omo-schedules"], (current) => current === undefined ? current : ({
      ...current,
      schedules: current.schedules.map((item) => item.id === schedule.id ? { ...item, cancelled: true } : item),
    }))
    void queryClient.invalidateQueries({ queryKey: ["omo-schedules"] })
  }

  return (
    <section className="mt-8 grid gap-6" aria-label="OmO schedules">
      {notice !== null && <p className="m-0 text-sm text-success" role="status" data-testid="omo-schedule-notice">{notice}</p>}
      {schedulesQuery.isPending && <p className="text-sm text-muted" role="status">Loading OmO schedules…</p>}
      {schedulesQuery.error !== null && <p className="max-w-prose text-sm text-error" role="alert">{errorMessage(schedulesQuery.error)}</p>}
      {schedulesQuery.data !== undefined && (
        <>
          {!schedulesQuery.data.willFire && (
            <p className="max-w-prose border-b border-hairline py-3 text-sm text-tool" role="status" data-testid="omo-runner-badge">
              OmO schedule runner is not live. No OmO schedules will fire.
            </p>
          )}
          <p className="m-0 text-sm text-muted">
            Runners: <span className="tabular-nums">{schedulesQuery.data.runners.live} live</span> of <span className="tabular-nums">{schedulesQuery.data.runners.total} records</span>
          </p>
          {schedulesQuery.data.invalidRecords > 0 && <p className="m-0 text-sm text-tool">Unreadable schedule records: {schedulesQuery.data.invalidRecords}</p>}
          <section className="grid gap-2" aria-labelledby="omo-schedule-list-heading">
            <h2 id="omo-schedule-list-heading">Schedules</h2>
            {schedulesQuery.data.schedules.map((schedule) => (
              <OmoScheduleRow key={schedule.id} schedule={schedule} primary={schedule.id === primaryScheduleId} onCancel={canceled} />
            ))}
            {schedulesQuery.data.schedules.length === 0 && <p className="text-sm text-muted">No OmO schedules found.</p>}
          </section>
        </>
      )}
    </section>
  )
}
