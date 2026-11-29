import dagre from "@dagrejs/dagre"
import type { Edge, Node } from "@xyflow/react"

export const GRAPH_NODE_WIDTH = 240
export const GRAPH_NODE_HEIGHT = 192

export type GraphNodeData = {
  readonly label: string
  readonly status: string
  readonly kind: "session" | "task" | "dag"
  readonly elapsed?: string
  readonly model?: string
  readonly taskId?: string
  readonly sessionId?: string
  readonly wave?: number
  readonly critical?: boolean
  readonly lastTool?: string | null
  readonly lastAssistant?: string | null
  readonly turns?: number
  readonly lastError?: string
  readonly selectable?: boolean
}

export type GraphNode = Node<GraphNodeData, "graph">
export type GraphEdge = Edge

export type GraphLayout = {
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
}

export type GraphBand = {
  readonly id: string
  readonly label: string
  readonly position: { readonly x: number; readonly y: number }
  readonly width: number
  readonly height: number
}

function compactTaskPositions(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  rankById: ReadonlyMap<string, number>,
): ReadonlyMap<string, { readonly x: number; readonly y: number }> | null {
  const cellWidth = GRAPH_NODE_WIDTH + 32
  const cellHeight = GRAPH_NODE_HEIGHT + 64
  const columns = Math.ceil(Math.sqrt(nodes.length * 2 * cellHeight / cellWidth))
  const ranks = new Map<number, GraphNode[]>()
  for (const node of nodes) {
    const rank = rankById.get(node.id)
    if (rank === undefined) throw new TypeError(`Graph node ${node.id} has no layout rank`)
    const level = ranks.get(rank) ?? []
    level.push(node)
    ranks.set(rank, level)
  }
  if ([...ranks.values()].every((level) => level.length <= columns)) return null

  const focusNodeId = nodes[Math.floor(nodes.length / 2)]?.id
  const focusEdge = focusNodeId === undefined
    ? undefined
    : edges.find((edge) => edge.source === focusNodeId || edge.target === focusNodeId)
  const focusNeighborId = focusEdge === undefined || focusNodeId === undefined
    ? undefined
    : focusEdge.source === focusNodeId ? focusEdge.target : focusEdge.source
  const positions = new Map<string, { readonly x: number; readonly y: number }>()
  let rowOffset = 0
  for (const [rank, level] of [...ranks].sort(([first], [second]) => first - second)) {
    const occupied = new Set<number>()
    const cells = new Map<string, number>()
    const anchors = [focusNeighborId, focusNodeId]
      .filter((id): id is string => id !== undefined && level.some((node) => node.id === id))
    anchors.forEach((id, index) => {
      const column = Math.floor(columns / 2) + (anchors.length === 2 ? index : 0)
      cells.set(id, column)
      occupied.add(column)
    })
    let nextCell = 0
    for (const node of level) {
      let cell = cells.get(node.id)
      if (cell === undefined) {
        while (occupied.has(nextCell)) nextCell += 1
        cell = nextCell
        occupied.add(cell)
        nextCell += 1
      }
      positions.set(node.id, {
        x: 24 + (cell % columns) * cellWidth,
        y: 24 + (rowOffset + Math.floor(cell / columns)) * cellHeight,
      })
    }
    rowOffset += Math.ceil(level.length / columns)
  }
  return positions
}

export function layoutGraph(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): GraphLayout {
  const graph = new dagre.graphlib.Graph()
    .setGraph({ rankdir: "TB", nodesep: 32, ranksep: 64, marginx: 24, marginy: 24 })
    .setDefaultEdgeLabel(() => ({}))
  for (const node of nodes) graph.setNode(node.id, { width: GRAPH_NODE_WIDTH, height: GRAPH_NODE_HEIGHT })
  for (const edge of edges) graph.setEdge(edge.source, edge.target)
  dagre.layout(graph)
  const rankById = new Map(nodes.map((node) => [node.id, Math.round(graph.node(node.id).y)] as const))
  const compactPositions = nodes.some((node) => node.data.kind === "task")
    ? compactTaskPositions(nodes, edges, rankById)
    : null
  return {
    nodes: nodes.map((node) => {
      const point = graph.node(node.id)
      return {
        ...node,
        style: { width: GRAPH_NODE_WIDTH, height: GRAPH_NODE_HEIGHT },
        position: compactPositions?.get(node.id) ?? {
            x: point.x - GRAPH_NODE_WIDTH / 2,
            y: point.y - GRAPH_NODE_HEIGHT / 2,
          },
      }
    }),
    edges: edges.map((edge) => ({ ...edge, type: "smoothstep" })),
  }
}
