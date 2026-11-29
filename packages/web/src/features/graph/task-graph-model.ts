import type { ProjectTaskItem } from "../../lib/project-activity-model"
import { elapsedLabel, itemDisplayName } from "../sessions/session-model"
import type { GraphEdge, GraphLayout, GraphNode } from "./graph-model"

function mainNode(rootSessionId: string): GraphNode {
  return {
    id: `main:${rootSessionId}`,
    type: "graph",
    position: { x: 0, y: 0 },
    data: {
      label: `Main session ${rootSessionId}`,
      status: "root",
      kind: "session",
      sessionId: rootSessionId,
    },
  }
}

export function buildTaskGraph(items: readonly ProjectTaskItem[], now: number): GraphLayout {
  const roots = new Map<string, GraphNode>()
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const childSessions = new Map(
    items.flatMap((item) => item.kind === "task" && item.task.child_session_id !== undefined
      ? [[`${item.rootSessionId}:${item.task.child_session_id}`, item.id] as const]
      : []),
  )
  const ancestry = new Map<string, Map<number, string>>()

  for (const item of items) {
    if (item.kind === "main") {
      const root = mainNode(item.rootSessionId)
      roots.set(item.rootSessionId, root)
      ancestry.set(item.rootSessionId, new Map())
      nodes.push(root)
      continue
    }
    if (item.kind !== "task") continue

    const root = roots.get(item.rootSessionId) ?? mainNode(item.rootSessionId)
    if (!roots.has(item.rootSessionId)) {
      roots.set(item.rootSessionId, root)
      ancestry.set(item.rootSessionId, new Map())
      nodes.push(root)
    }
    const levels = ancestry.get(item.rootSessionId) ?? new Map<number, string>()
    const task = item.task
    const parentId = childSessions.get(`${item.rootSessionId}:${task.parent_session_id}`)
      ?? (item.depth <= 1 ? root.id : levels.get(item.depth - 1) ?? root.id)
    nodes.push({
      id: item.id,
      type: "graph",
      position: { x: 0, y: 0 },
      data: {
        label: itemDisplayName(item),
        status: task.status,
        kind: "task",
        elapsed: elapsedLabel(task, now),
        ...(task.model === undefined ? {} : { model: task.model }),
        taskId: task.task_id,
        ...(task.child_session_id === undefined ? {} : { sessionId: task.child_session_id }),
      },
    })
    edges.push({ id: `${parentId}->${item.id}`, source: parentId, target: item.id })
    levels.set(item.depth, item.id)
    for (const level of [...levels.keys()]) if (level > item.depth) levels.delete(level)
    ancestry.set(item.rootSessionId, levels)
  }
  return { nodes, edges }
}
