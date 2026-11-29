import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, layoutGraph } from "./graph-model"
import type { GraphNode } from "./graph-model"
import type { ProjectTaskItem } from "../../lib/project-activity-model"
import type { DagActivity, DagGraph, DagRun } from "./dag-record-model"

export function buildDagGraph(
  run: DagRun,
  activity: readonly DagActivity[],
  taskItems: readonly ProjectTaskItem[] = [],
): DagGraph {
  const activityByNode = new Map(activity.map((item) => [item.nodeId, item] as const))
  const sessionByTaskId = new Map(taskItems.flatMap((item) =>
    item.kind === "task" && item.task.child_session_id !== undefined
      ? [[item.task.task_id, item.task.child_session_id] as const]
      : []))
  const critical = new Set(run.criticalPath)
  const waveByNode = new Map(run.waves.flatMap((wave) => wave.nodeIds.map((nodeId) => [nodeId, wave.index] as const)))
  const nodes = run.nodes.map((node): GraphNode => {
    const live = activityByNode.get(node.id)
    const error = node.lastError?.["message"]
    const wave = waveByNode.get(node.id)
    const sessionId = node.taskId === undefined ? undefined : sessionByTaskId.get(node.taskId)
    return {
      id: node.id,
      type: "graph",
      position: { x: 0, y: 0 },
      data: {
        label: node.label,
        status: node.state,
        kind: "dag",
        ...(node.model === undefined ? {} : { model: node.model }),
        ...(node.taskId === undefined ? {} : { taskId: node.taskId }),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(wave === undefined ? {} : { wave }),
        critical: critical.has(node.id),
        ...(live === undefined ? {} : {
          turns: live.turns,
          lastTool: live.lastTool,
          lastAssistant: live.lastAssistant,
        }),
        ...(typeof error === "string" ? { lastError: error } : {}),
      },
    }
  })
  const layout = layoutGraph(nodes, run.edges.map((edge) => ({
    id: `${edge.from}->${edge.to}`,
    source: edge.from,
    target: edge.to,
    ...(critical.has(edge.from) && critical.has(edge.to)
      ? { style: { stroke: "var(--color-accent)", strokeWidth: 2 } }
      : {}),
  })))
  const bands = run.waves.flatMap((wave) => {
    const waveNodes = layout.nodes.filter((node) => node.data.wave === wave.index)
    if (waveNodes.length === 0) return []
    const left = Math.min(...waveNodes.map((node) => node.position.x))
    const top = Math.min(...waveNodes.map((node) => node.position.y))
    const right = Math.max(...waveNodes.map((node) => node.position.x + GRAPH_NODE_WIDTH))
    const bottom = Math.max(...waveNodes.map((node) => node.position.y + GRAPH_NODE_HEIGHT))
    return [{
      id: `wave-${wave.index}`,
      label: `Wave ${wave.index + 1}`,
      position: { x: left - 16, y: top - 32 },
      width: right - left + 32,
      height: bottom - top + 48,
    }]
  })
  return {
    ...layout,
    bands,
    waves: run.waves,
    diagnostics: run.diagnostics,
    amendHistory: run.amendHistory,
  }
}
