import { useEffect, useMemo, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createApiClient } from "../../lib/api"
import { identifyProjects } from "../sessions/session-model"
import { projectTaskDocumentQueryKey } from "../../lib/project-task-stream"
import { createStreamStore, PROJECTS_QUERY_KEY } from "../../lib/stream"
import type { ProjectTaskItem } from "../../lib/project-activity-model"
import {
  parseDagDocument,
  parseDagLibrary,
  parseDagRuns,
  parseProjectThreads,
} from "./dag-record-model"
import type { DagActivity, DagRun, GraphThread } from "./dag-record-model"

const api = createApiClient()

export type GraphMode = "tasks" | "runs" | "definitions"

export function useGraphExplorer() {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<GraphMode>("tasks")
  const [projectId, setProjectId] = useState<string | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const stream = useMemo(() => createStreamStore({ queryClient, api }), [queryClient])
  const projects = useQuery({
    queryKey: [...PROJECTS_QUERY_KEY, "graph"],
    queryFn: async () => {
      const identity = await api.me()
      const result = await api.listProjects(true, identity.role === "admin" ? identity.user.id : undefined)
      return {
        headSeq: result.headSeq,
        projects: await identifyProjects(result.items),
      }
    },
    staleTime: Infinity,
  })
  const selectedProject = projects.data?.projects.find((project) => project.id === projectId)
  const taskDocId = selectedProject === undefined ? null : `project:${selectedProject.id}:tasks`
  const tasks = useQuery({
    queryKey: taskDocId === null ? ["docs", "graph-empty"] : projectTaskDocumentQueryKey(taskDocId),
    queryFn: () => {
      if (selectedProject === undefined) throw new TypeError("No graph project is selected")
      return api.getProjectTaskDocument(selectedProject.id)
    },
    enabled: selectedProject !== undefined,
    staleTime: 0,
  })
  const dagRuns = useQuery({
    queryKey: ["dag-runs", projectId],
    queryFn: async () => {
      if (selectedProject === undefined) throw new TypeError("No graph project is selected")
      return parseDagRuns(await api.getProjectDagRuns(selectedProject.id))
    },
    enabled: selectedProject !== undefined,
    staleTime: 0,
  })
  const projectThreads = useQuery({
    queryKey: ["graph-threads", projectId],
    queryFn: async () => {
      if (selectedProject === undefined) throw new TypeError("No graph project is selected")
      return parseProjectThreads(await api.listProjectThreads(selectedProject.id))
    },
    enabled: selectedProject !== undefined,
    staleTime: 0,
  })
  const definitions = useQuery({
    queryKey: ["dag-library", projectId],
    queryFn: async () => {
      if (selectedProject === undefined) throw new TypeError("No graph project is selected")
      return parseDagLibrary(await api.getDagLibrary(selectedProject.id))
    },
    enabled: selectedProject !== undefined && mode === "definitions",
  })

  useEffect(() => {
    if (projects.data === undefined) return
    stream.start(projects.data.headSeq)
  }, [projects.data, stream])
  useEffect(() => () => stream.close(), [stream])
  useEffect(() => {
    if (projectId === null && projects.data?.projects[0] !== undefined) {
      setProjectId(projects.data.projects[0].id)
    }
  }, [projectId, projects.data])
  useEffect(() => {
    if (taskDocId === null || tasks.data === undefined) return
    void stream.subscribeDoc({ docId: taskDocId, epoch: tasks.data.epoch, rev: tasks.data.rev })
    return () => { void stream.unsubscribeDoc(taskDocId) }
  }, [stream, taskDocId, tasks.data])

  const runs = dagRuns.data?.runs ?? []
  const selectedRun = runs.find((run) => run.runId === runId) ?? runs[0]
  useEffect(() => {
    if (runId === null && runs[0] !== undefined) setRunId(runs[0].runId)
    if (runId !== null && !runs.some((run) => run.runId === runId)) setRunId(runs[0]?.runId ?? null)
  }, [runId, runs])

  const dagDocId = selectedProject === undefined || selectedRun === undefined
    ? null
    : `dag:${selectedProject.id}:${selectedRun.runId}`
  const dagDocument = useQuery({
    queryKey: ["dag-document", dagDocId],
    queryFn: async () => {
      if (dagDocId === null) throw new TypeError("No DAG run is selected")
      return parseDagDocument(await api.getDocument(dagDocId))
    },
    enabled: dagDocId !== null && mode === "runs",
    staleTime: 0,
  })
  useEffect(() => {
    if (dagDocId === null || dagDocument.data === undefined) return
    void stream.subscribeDoc({
      docId: dagDocId,
      epoch: dagDocument.data.epoch,
      rev: dagDocument.data.rev,
    })
    const unlisten = stream.listenDoc(dagDocId, () => {
      void queryClient.invalidateQueries({ queryKey: ["dag-document", dagDocId] })
    })
    return () => {
      unlisten()
      void stream.unsubscribeDoc(dagDocId)
    }
  }, [dagDocument.data, dagDocId, queryClient, stream])

  const taskItems: readonly ProjectTaskItem[] = tasks.data?.snapshot.items ?? []
  const dagRun: DagRun | undefined = dagDocument.data?.run ?? selectedRun
  const activity: readonly DagActivity[] = dagDocument.data?.activity ?? []
  const threads: readonly GraphThread[] = projectThreads.data ?? []

  function changeProject(nextProjectId: string): void {
    setProjectId(nextProjectId)
    setRunId(null)
  }

  return {
    api,
    stream,
    mode,
    setMode,
    projectId,
    changeProject,
    projects,
    selectedProject,
    tasks,
    taskItems,
    taskAgentDirHash: tasks.data?.snapshot.agentDirHash,
    dagRuns,
    runs,
    selectedRun,
    runId,
    setRunId,
    dagRun,
    activity,
    dagDocument,
    threads,
    definitions,
    unsupportedSchemaRunCount: dagRuns.data?.unsupportedSchemaRuns ?? 0,
    unreadableRunCount: dagRuns.data?.unreadableRuns ?? 0,
  }
}
