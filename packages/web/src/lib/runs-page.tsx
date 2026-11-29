import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { ProjectListItem } from "./api-model"
import { RunDetail } from "./run-detail"
import { RUN_FILTER_STATES, RUN_FILTER_TRIGGERS, RunList } from "./run-list"
import type { RunRecord, RunTrigger } from "./run-model"
import { runTrigger } from "./run-model"
import { createStreamStore } from "./stream"
import type { StreamStoreOptions } from "./stream"

type RunsApi = Pick<ReturnType<typeof createApiClient>,
  "listRuns" | "listProjects" | "getRun" | "cancelRun" | "retryRun" | "killSwitchState" | "subscribeDoc" | "unsubscribeDoc">

type RunsPageProps = {
  readonly api?: RunsApi
  readonly eventSourceFactory?: StreamStoreOptions["eventSourceFactory"]
}

const defaultApi = createApiClient()

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "Runs could not be loaded"
}

function matches(run: RunRecord, projectId: string, state: string, trigger: RunTrigger | ""): boolean {
  return (projectId.length === 0 || run.projectId === projectId)
    && (state.length === 0 || run.state === state)
    && (trigger.length === 0 || runTrigger(run) === trigger)
}

export function RunsPage({ api = defaultApi, eventSourceFactory }: RunsPageProps) {
  const queryClient = useQueryClient()
  const [projectId, setProjectId] = useState("")
  const [state, setState] = useState("")
  const [trigger, setTrigger] = useState<RunTrigger | "">("")
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("run"))
  const streamStarted = useRef(false)
  const stream = useMemo(() => createStreamStore({
    queryClient,
    api,
    ...(eventSourceFactory === undefined ? {} : { eventSourceFactory }),
  }), [api, eventSourceFactory, queryClient])
  const runs = useQuery({ queryKey: ["runs"], queryFn: () => api.listRuns() })
  const projects = useQuery({
    queryKey: ["run-projects"],
    queryFn: async () => (await api.listProjects(false)).items,
  })
  const cursor = useQuery({
    queryKey: ["run-stream-cursor"],
    queryFn: async () => (await api.listProjects(false)).headSeq,
  })

  useEffect(() => {
    if (cursor.data === undefined || streamStarted.current) return
    stream.start(cursor.data)
    streamStarted.current = true
  }, [cursor.data, stream])
  useEffect(() => () => stream.close(), [stream])

  const projectsList: readonly ProjectListItem[] = projects.data ?? []
  const visibleRuns = (runs.data ?? []).filter((run) => matches(run, projectId, state, trigger))
  const selected = visibleRuns.find((run) => run.id === selectedId)
  const waiting = runs.isPending || projects.isPending || cursor.isPending
  const error = runs.error ?? projects.error ?? cursor.error

  return (
    <section className="grid min-w-0 max-w-full gap-5" aria-label="Runs">
      <p className="m-0 max-w-prose text-sm text-muted">
        Run state changes come from the daemon event stream. Worktrees are removed manually.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="grid gap-2 text-sm text-heading">
          Project
          <select className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={projectId} onChange={(event) => setProjectId(event.currentTarget.value)}>
            <option value="">All projects</option>
            {projectsList.flatMap((project) => "registered" in project ? [] : [
              <option value={project.id} key={project.id}>{project.name}</option>,
            ])}
          </select>
        </label>
        <label className="grid gap-2 text-sm text-heading">
          State
          <select className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={state} onChange={(event) => setState(event.currentTarget.value)}>
            {RUN_FILTER_STATES.map((value) => <option value={value} key={value}>{value || "All states"}</option>)}
          </select>
        </label>
        <label className="grid gap-2 text-sm text-heading">
          Trigger
          <select className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={trigger} onChange={(event) => setTrigger(RUN_FILTER_TRIGGERS.find((item) => item === event.currentTarget.value) ?? "")}>
            {RUN_FILTER_TRIGGERS.map((value) => <option value={value} key={value}>{value || "All triggers"}</option>)}
          </select>
        </label>
      </div>
      {waiting && <p className="m-0 text-sm text-muted" role="status">Loading runs…</p>}
      {error !== null && <p className="m-0 text-sm text-error" role="alert">{errorText(error)}</p>}
      {runs.data !== undefined && (
        <RunList
          runs={visibleRuns}
          projects={projectsList}
          selectedId={selectedId}
          onSelect={(id) => setSelectedId(id)}
        />
      )}
      {selected !== undefined && <RunDetail run={selected} api={api} />}
      {selectedId !== null && selected === undefined && !waiting && (
        <p className="m-0 text-sm text-muted" role="status">This run is not in the current filter. Clear the filters to open it.</p>
      )}
    </section>
  )
}
