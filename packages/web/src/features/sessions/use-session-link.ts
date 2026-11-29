import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { createApiClient } from "../../lib/api"
import type { ThreadRecord } from "../../lib/run-model"
import type { ProjectTaskItem } from "../../lib/project-activity-model"
import type { SessionProject } from "./session-model"

type SessionLinkRequest = {
  readonly api: ReturnType<typeof createApiClient>
  readonly project: SessionProject | undefined
  readonly searchSessionId?: string
  readonly searchThread?: string
}

type SessionSelection = {
  readonly items: readonly ProjectTaskItem[]
  readonly itemsReady: boolean
  readonly selectedId: string | null
  readonly viewedItem: ProjectTaskItem | null
  readonly selectItem: (item: ProjectTaskItem) => void
}

export function useSessionLink(input: { readonly request: SessionLinkRequest; readonly selection: SessionSelection }) {
  const { api, project, searchSessionId, searchThread } = input.request
  const { items, itemsReady, selectedId, viewedItem, selectItem } = input.selection
  const queryClient = useQueryClient()
  const threadsQuery = useQuery({
    queryKey: ["threads", project?.id],
    queryFn: async () => {
      if (project?.registered !== true) throw new TypeError("A registered project is required to list Gateway threads")
      return api.listThreads(project.id)
    },
    enabled: project?.registered === true,
    staleTime: 0,
  })
  const linkedThread = searchThread === undefined
    ? undefined
    : threadsQuery.data?.find((thread) => thread.thread === searchThread)
  const linkedRootSessionId = searchSessionId ?? linkedThread?.sessionId ?? null
  const threadResolutionPending = searchSessionId === undefined &&
    searchThread !== undefined &&
    project?.registered === true &&
    threadsQuery.isPending
  const linkedRootItem = linkedRootSessionId === null
    ? undefined
    : items.find((item) => item.kind === "main" && item.rootSessionId === linkedRootSessionId)
  const viewedRootSessionId = viewedItem?.rootSessionId
  const gatewayThread: ThreadRecord | null = viewedRootSessionId === undefined
    ? null
    : linkedThread !== undefined && linkedThread.sessionId === viewedRootSessionId
      ? linkedThread
      : threadsQuery.data?.find((thread) => thread.sessionId === viewedRootSessionId) ?? null
  const threadLookupFailed = searchSessionId === undefined &&
    searchThread !== undefined &&
    threadsQuery.error !== null
  const sessionNotFound = (searchSessionId !== undefined || searchThread !== undefined) &&
    itemsReady &&
    !threadResolutionPending &&
    !threadLookupFailed &&
    linkedRootItem === undefined

  useEffect(() => {
    if (selectedId !== null || items.length === 0) return
    if (searchSessionId !== undefined || searchThread !== undefined) {
      if (threadResolutionPending) return
      if (linkedRootItem !== undefined) selectItem(linkedRootItem)
      return
    }
    const first = items.find((item) => item.kind === "main") ?? items[0]
    if (first !== undefined) selectItem(first)
  }, [items, linkedRootItem, searchSessionId, searchThread, selectItem, selectedId, threadResolutionPending])

  function refreshThreads(): void {
    if (project?.registered === true) {
      void queryClient.invalidateQueries({ queryKey: ["threads", project.id] })
    }
  }

  return {
    threadsQuery,
    threadResolutionPending,
    gatewayThread,
    sessionNotFound,
    refreshThreads,
  }
}
