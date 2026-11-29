import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "../../lib/api"
import type { ProjectTaskDocument, ProjectTaskItem } from "../../lib/project-activity-model"
import { projectTaskDocumentQueryKey } from "../../lib/project-task-stream"
import { PROJECTS_QUERY_KEY, createStreamStore } from "../../lib/stream"
import { identifyProjects, transcriptDocumentId } from "./session-model"
import { useSessionLink } from "./use-session-link"
import type { SessionFilter } from "./session-tree"
import { applyTranscriptFrame, parseTranscriptState, prependTranscriptPage } from "../transcript/model"
import type { TranscriptState } from "../transcript/model"

const api = createApiClient()

export function useSessionExplorer(searchProjectId?: string, searchSessionId?: string, searchThread?: string) {
  const queryClient = useQueryClient()
  const pausedRef = useRef(false)
  const [projectId, setProjectId] = useState<string | null>(searchProjectId ?? null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [viewedId, setViewedId] = useState<string | null>(null)
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null)
  const [expandedTurnId, setExpandedTurnId] = useState<string | null>(null)
  const [hiddenFilters, setHiddenFilters] = useState<readonly SessionFilter[]>([])
  const [hideCompleted, setHideCompleted] = useState(false)
  const [todoVisible, setTodoVisible] = useState(true)
  const [paused, setPaused] = useState(false)
  const [followLatest, setFollowLatest] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [readBudget, setReadBudget] = useState(4_194_304)
  const [actionError, setActionError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<TranscriptState | null>(null)
  const transcriptRef = useRef<TranscriptState | null>(null)
  pausedRef.current = paused
  transcriptRef.current = transcript

  const stream = useMemo(() => createStreamStore({
    queryClient,
    api,
    documentPaused: () => pausedRef.current,
  }), [queryClient])
  const projects = useQuery({
    queryKey: [...PROJECTS_QUERY_KEY, "sessions"],
    queryFn: async () => {
      const identity = await api.me()
      const result = await api.listProjects(true, identity.role === "admin" ? identity.user.id : undefined)
      return {
        ...result,
        projects: await identifyProjects(result.items),
        ...(identity.user.settings?.readBytes === undefined ? {} : { defaultReadBytes: identity.user.settings.readBytes }),
      }
    },
    staleTime: Infinity,
  })
  const selectedProject = projects.data?.projects.find((project) => project.id === projectId)
  const taskDocId = selectedProject === undefined ? null : `project:${selectedProject.id}:tasks`
  const taskDocument = useQuery({
    queryKey: taskDocId === null ? ["docs", "sessions-empty"] : projectTaskDocumentQueryKey(taskDocId),
    queryFn: async () => {
      if (selectedProject === undefined) throw new TypeError("No project is selected")
      return api.getProjectTaskDocument(selectedProject.id)
    },
    enabled: selectedProject !== undefined,
    staleTime: 0,
  })
  const taskItems = taskDocument.data?.snapshot.items
  const agentDirHash = taskDocument.data?.snapshot.agentDirHash
  // A linked session outside the task tree (a run's root session) is listed only once its transcript exists;
  // a session that is not there stays "not found" instead of appearing as an empty main session.
  const linkedItem = useMemo((): ProjectTaskItem | null => {
    if (taskItems === undefined || searchSessionId === undefined) return null
    if (taskItems.some((item) => item.kind === "main" && item.rootSessionId === searchSessionId)) return null
    return { id: `main:${searchSessionId}`, kind: "main", rootSessionId: searchSessionId, depth: 0 }
  }, [taskItems, searchSessionId])
  const linkedTranscriptId = selectedProject === undefined || linkedItem === null
    ? null
    : transcriptDocumentId(selectedProject.id, linkedItem, agentDirHash)
  const linkedTranscript = useQuery({
    queryKey: ["transcript", linkedTranscriptId],
    queryFn: async () => {
      if (linkedTranscriptId === null) throw new TypeError("No linked session is selected")
      return parseTranscriptState(await api.getDocument(linkedTranscriptId))
    },
    enabled: linkedTranscriptId !== null,
    staleTime: Infinity,
  })
  const linkedMissing = linkedTranscript.error instanceof ApiError && linkedTranscript.error.code === "not_found"
  const linkedPending = linkedItem !== null && linkedTranscript.isPending
  const items = useMemo(
    () => linkedItem === null || linkedPending || linkedMissing ? taskItems ?? [] : [...(taskItems ?? []), linkedItem],
    [taskItems, linkedItem, linkedPending, linkedMissing],
  )
  const selectedItem = items.find((item) => item.id === selectedId) ?? null
  const viewedItem = items.find((item) => item.id === viewedId) ?? selectedItem
  const transcriptId = selectedProject === undefined
    ? null
    : viewedItem === null
      ? null
      : transcriptDocumentId(selectedProject.id, viewedItem, agentDirHash)
  const transcriptQuery = useQuery({
    queryKey: ["transcript", transcriptId],
    queryFn: async () => {
      if (transcriptId === null) throw new TypeError("No session or task is selected")
      return parseTranscriptState(await api.getDocument(transcriptId))
    },
    enabled: transcriptId !== null,
    staleTime: Infinity,
  })

  useEffect(() => {
    if (projects.data === undefined) return
    stream.start(projects.data.headSeq)
  }, [projects.data, stream])
  useEffect(() => () => stream.close(), [stream])
  useEffect(() => {
    if (projectId === null && projects.data?.projects[0] !== undefined) setProjectId(projects.data.projects[0].id)
  }, [projectId, projects.data])
  useEffect(() => {
    if (projects.data?.defaultReadBytes !== undefined) setReadBudget(projects.data.defaultReadBytes)
  }, [projects.data?.defaultReadBytes])
  useEffect(() => {
    if (taskDocId === null || taskDocument.data === undefined) return
    void stream.subscribeDoc({ docId: taskDocId, epoch: taskDocument.data.epoch, rev: taskDocument.data.rev })
    return () => { void stream.unsubscribeDoc(taskDocId) }
  }, [stream, taskDocId, taskDocument.data])
  useEffect(() => {
    setTranscript(transcriptQuery.data ?? null)
    setSelectedTurnId(transcriptQuery.data?.snapshot.turns.at(-1)?.id ?? null)
    setExpandedTurnId(null)
  }, [transcriptId, transcriptQuery.data])
  useEffect(() => {
    if (transcriptId === null || transcriptQuery.data === undefined) return
    const unlisten = stream.listenDoc(transcriptId, (frame) => {
      if (pausedRef.current) return
      const current = transcriptRef.current
      if (current === null) return
      const updated = applyTranscriptFrame(current, frame)
      if (updated === null) {
        void api.getDocument(transcriptId)
          .then(parseTranscriptState)
          .then(setTranscript)
          .catch((error: unknown) => setActionError(error instanceof Error ? error.message : "Transcript refresh failed"))
      } else setTranscript(updated)
    })
    void stream.subscribeDoc({ docId: transcriptId, epoch: transcriptQuery.data.epoch, rev: transcriptQuery.data.rev })
    return () => {
      unlisten()
      void stream.unsubscribeDoc(transcriptId)
    }
  }, [stream, transcriptId, transcriptQuery.data])
  useEffect(() => {
    if (selectedId !== null && !items.some((item) => item.id === selectedId)) {
      setSelectedId(searchSessionId === undefined && searchThread === undefined
        ? items.find((item) => item.kind === "main")?.id ?? null
        : null)
      setViewedId(null)
    }
  }, [items, selectedId, searchSessionId, searchThread])

  function selectItem(item: ProjectTaskItem): void {
    setSelectedId(item.id)
    setViewedId(item.id)
    setSelectedTurnId(null)
    setExpandedTurnId(null)
  }

  const sessionLink = useSessionLink({
    request: {
      api,
      project: selectedProject,
      ...(searchSessionId === undefined ? {} : { searchSessionId }),
      ...(searchThread === undefined ? {} : { searchThread }),
    },
    selection: {
      items,
      itemsReady: taskDocument.data !== undefined && !linkedPending,
      selectedId,
      viewedItem,
      selectItem,
    },
  })

  function toggleFilter(filter: SessionFilter): void {
    setHiddenFilters((current) => current.includes(filter)
      ? current.filter((item) => item !== filter)
      : [...current, filter])
  }

  async function refresh(): Promise<void> {
    if (selectedProject === undefined || taskDocId === null) return
    setActionError(null)
    try {
      const refreshed = await api.getProjectTaskDocument(selectedProject.id)
      queryClient.setQueryData<ProjectTaskDocument>(projectTaskDocumentQueryKey(taskDocId), refreshed)
      if (transcriptId !== null) setTranscript(parseTranscriptState(await api.getDocument(transcriptId)))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Refresh failed")
    }
  }

  async function loadOlder(): Promise<void> {
    const first = transcript?.snapshot.turns[0]
    if (first === undefined || transcript === null) return
    setLoadingOlder(true)
    try {
      const page = await api.getDocument(transcript.docId, { beforeTurn: first.id })
      setTranscript((current) => current === null ? current : prependTranscriptPage(current, page) ?? current)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Older turns could not be loaded")
    } finally {
      setLoadingOlder(false)
    }
  }

  async function updateReadBudget(readBytes: number): Promise<void> {
    setActionError(null)
    try {
      const settings = await api.updateUserSettings({ readBytes })
      setReadBudget(settings.readBytes)
      if (transcriptId !== null) setTranscript(parseTranscriptState(await api.getDocument(transcriptId)))
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Read budget could not be saved")
    }
  }

  function togglePause(): void {
    if (paused) void refresh()
    setPaused(!paused)
  }

  const activeTranscript = transcript?.docId === transcriptId ? transcript : null

  return {
    api,
    projects,
    projectId,
    selectedProject,
    ...sessionLink,
    taskDocument,
    taskDocId,
    items,
    selectedId,
    setSelectedId,
    selectedItem,
    viewedId,
    viewedItem,
    setViewedId,
    selectItem,
    hiddenFilters,
    toggleFilter,
    hideCompleted,
    setHideCompleted,
    todoVisible,
    setTodoVisible,
    paused,
    togglePause,
    followLatest,
    setFollowLatest,
    readBudget,
    updateReadBudget,
    actionError,
    setActionError,
    transcript: activeTranscript,
    setTranscript,
    transcriptId,
    transcriptQuery,
    selectedTurnId,
    setSelectedTurnId,
    expandedTurnId,
    setExpandedTurnId,
    loadingOlder,
    loadOlder,
    refresh,
  }
}
