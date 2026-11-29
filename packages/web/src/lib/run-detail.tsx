import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { RunRecord } from "./run-model"
import { runDuration, runTrigger } from "./run-model"

type RunDetailApi = Pick<ReturnType<typeof createApiClient>, "getRun" | "cancelRun" | "retryRun" | "killSwitchState">

type RunDetailProps = {
  readonly run: RunRecord
  readonly api?: RunDetailApi
}

const defaultApi = createApiClient()
const ENDING_STATES = ["closed", "kept"] as const
const RETRYABLE_OUTCOMES = ["failed", "cancelled", "timed_out", "lost", "skipped"] as const

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "The run action could not be completed"
}

export function RunDetail({ run: initialRun, api = defaultApi }: RunDetailProps) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const killSwitch = useQuery({
    queryKey: ["kill-switch"],
    queryFn: () => api.killSwitchState(),
  })
  const query = useQuery({
    queryKey: ["run", initialRun.id],
    queryFn: () => api.getRun(initialRun.id),
    initialData: initialRun,
  })
  const run = query.data
  const canCancel = !ENDING_STATES.some((state) => state === run.state)
  const canRetry = !killSwitch.isPending && killSwitch.error === null && killSwitch.data?.held !== true
    && run.state === "closed"
    && RETRYABLE_OUTCOMES.some((outcome) => outcome === run.outcome)

  async function act(action: "cancel" | "retry"): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const updated = action === "cancel" ? await api.cancelRun(run.id) : await api.retryRun(run.id)
      queryClient.setQueryData(["run", updated.id], updated)
      queryClient.invalidateQueries({ queryKey: ["runs"] })
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 border-t border-hairline pt-5" aria-labelledby="run-detail-title" data-testid="run-detail">
      <h2 id="run-detail-title" className="block min-w-0 max-w-full [overflow-wrap:anywhere] text-[length:var(--font-size-lead)] font-semibold text-heading">Run details</h2>
      <dl className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-3 text-sm sm:grid-cols-2">
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">Run</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] text-heading">{run.id}</dd></div>
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">State</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] text-heading">{run.state}</dd></div>
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">Trigger</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] text-heading">{runTrigger(run)}</dd></div>
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">Duration</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] tabular-nums text-heading">{runDuration(run)}</dd></div>
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">Model</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] text-heading">{run.spec.model ?? "Project default"}</dd></div>
        <div className="min-w-0"><dt className="min-w-0 [overflow-wrap:anywhere] text-muted">Reasoning</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere] text-heading">{run.spec.thinking ?? "Project default"}</dd></div>
      </dl>
      <p className="m-0 min-w-0 max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere] [word-break:keep-all] text-base text-text">{run.spec.prompt}</p>
      {run.sessionId !== undefined && (
        <a
          className="inline-block min-w-0 max-w-full [overflow-wrap:anywhere] w-fit text-accent underline"
          href={`/sessions?project=${encodeURIComponent(run.projectId)}&session=${encodeURIComponent(run.sessionId)}${run.threadId === undefined ? "" : `&thread=${encodeURIComponent(run.threadId)}`}`}
        >
          Open transcript
        </a>
      )}
      {run.orphanChildren.length > 0 && (
        <p className="m-0 text-sm text-error" role="status">
          {run.orphanChildren.length} child {run.orphanChildren.length === 1 ? "task remains" : "tasks remain"} after the run closed.
        </p>
      )}
      {run.worktreePath !== undefined && (
        <div className="grid min-w-0 gap-2">
          <p className="m-0 text-sm text-muted">Worktree removal is manual. Copy this command and run it yourself:</p>
          <code className="block min-w-0 break-all rounded-[var(--radius-control)] bg-panel p-3 text-sm text-text">
            git worktree remove {run.worktreePath}
          </code>
          {run.branch !== undefined && <p className="m-0 break-words text-sm text-muted">Branch: {run.branch}</p>}
        </div>
      )}
      {run.errorDetail !== undefined && <p className="m-0 text-sm text-error">{run.errorDetail}</p>}
      {error !== null && <p className="m-0 text-sm text-error" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        {canCancel && (
          <button className="min-h-11 min-w-0 max-w-full [overflow-wrap:anywhere] rounded-[var(--radius-control)] border border-control-edge px-4 text-heading disabled:opacity-60" type="button" disabled={busy} onClick={() => void act("cancel")}>
            Cancel run
          </button>
        )}
        {canRetry && (
          <button className="min-h-11 min-w-0 max-w-full [overflow-wrap:anywhere] rounded-[var(--radius-control)] bg-accent px-4 font-semibold text-panel disabled:opacity-60" type="button" disabled={busy} onClick={() => void act("retry")}>
            Retry run
          </button>
        )}
      </div>
    </section>
  )
}
