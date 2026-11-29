import type { ProjectListItem } from "./api-model"
import type { RunRecord, WebRunState } from "./run-model"
import { runDuration, runTrigger } from "./run-model"

type RunListProps = {
  readonly runs: readonly RunRecord[]
  readonly projects: readonly ProjectListItem[]
  readonly selectedId: string | null
  readonly onSelect: (id: string) => void
}

function startedAt(run: RunRecord): string {
  return new Date(run.activeAt ?? run.createdAt).toLocaleString()
}

export function RunList({ runs, projects, selectedId, onSelect }: RunListProps) {
  return (
    <>
      <p className="m-0 text-sm text-muted sm:hidden">Scroll the table horizontally to see all run fields.</p>
      <div className="min-w-0 max-w-full overflow-x-auto" role="region" aria-label="Run table" tabIndex={0}>
        <table className="w-full min-w-[58rem] border-collapse text-left text-base">
          <thead>
            <tr className="border-b border-hairline text-muted">
              <th className="px-3 py-3 font-medium" scope="col">State</th>
              <th className="px-3 py-3 font-medium" scope="col">Project</th>
              <th className="px-3 py-3 font-medium" scope="col">Trigger</th>
              <th className="px-3 py-3 font-medium" scope="col">Started</th>
              <th className="px-3 py-3 font-medium" scope="col">Duration</th>
              <th className="px-3 py-3 font-medium" scope="col">Branch or worktree</th>
              <th className="px-3 py-3 font-medium" scope="col">Transcript</th>
              <th className="px-3 py-3 font-medium" scope="col">Orphan children</th>
              <th className="px-3 py-3 font-medium" scope="col">Run</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const project = projects.find((item) => !("registered" in item) && item.id === run.projectId)
              const location = run.branch ?? run.worktreePath ?? "Checkout"
              const selected = run.id === selectedId
              return (
                <tr className="border-b border-hairline align-top" key={run.id} data-testid="run-row" data-run-id={run.id}>
                  <td className="px-3 py-3 text-heading">{run.outcome ?? run.state}</td>
                  <td className="max-w-52 break-words px-3 py-3 text-text">{project?.name ?? run.projectId}</td>
                  <td className="px-3 py-3 text-text">{runTrigger(run)}</td>
                  <td className="whitespace-nowrap px-3 py-3 tabular-nums text-text">{startedAt(run)}</td>
                  <td className="whitespace-nowrap px-3 py-3 tabular-nums text-text">{runDuration(run)}</td>
                  <td className="max-w-56 break-all px-3 py-3 text-text">{location}</td>
                  <td className="px-3 py-3">
                    {run.sessionId === undefined
                      ? <span className="text-muted">{run.threadId === undefined ? "Not started" : "Unavailable"}</span>
                      : <a
                        className="inline-flex min-h-11 items-center text-accent underline"
                        href={`/sessions?project=${encodeURIComponent(run.projectId)}&session=${encodeURIComponent(run.sessionId)}${run.threadId === undefined ? "" : `&thread=${encodeURIComponent(run.threadId)}`}`}
                      >
                        Transcript
                      </a>}
                  </td>
                  <td className="px-3 py-3 text-text">
                    {run.orphanChildren.length === 0 ? "None" : `${run.orphanChildren.length} orphaned`}
                  </td>
                  <td className="px-3 py-3">
                    <button
                      className="min-h-11 rounded-[var(--radius-control)] px-2 text-accent underline hover:bg-selection"
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelect(run.id)}
                    >
                      Details
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {runs.length === 0 && <p className="border-t border-hairline py-4 text-sm text-muted">No runs match these filters.</p>}
      </div>
    </>
  )
}

export const RUN_FILTER_STATES: readonly (WebRunState | "")[] = ["", "queued", "creating", "active", "settled", "evaluating", "closed", "kept"]
export const RUN_FILTER_TRIGGERS = ["", "schedule", "loop", "ad-hoc"] as const
