import { useCallback, useMemo, useRef, useState } from "react"
import { Background, Controls, Handle, Position, ReactFlow } from "@xyflow/react"
import type { NodeProps, OnMove } from "@xyflow/react"
import type { Node } from "@xyflow/react"
import type { GraphBand, GraphLayout, GraphNode } from "./graph-model"
import "@xyflow/react/dist/style.css"
import "./graph-canvas.css"

type WaveBandNode = Node<{ readonly label: string }, "wave">
const NODE_TYPES = { graph: GraphNodeView, wave: WaveBand }
const FIT_VIEW_OPTIONS = { padding: 0.2, minZoom: 0.01, maxZoom: 1 } as const
const NO_GRAPH_BANDS: readonly GraphBand[] = []

type GraphCanvasProps = {
  readonly graph: GraphLayout
  readonly bands?: readonly GraphBand[]
  readonly label: string
  readonly emptyMessage: string
  readonly onSelectNode?: (node: GraphNode) => void
  readonly selectedNodeId?: string | null
}

function WaveBand({ data }: NodeProps<WaveBandNode>) {
  return <div className="graph-wave-band" aria-hidden="true"><span>{data.label}</span></div>
}

function GraphNodeView({ data, id, selected }: NodeProps<GraphNode>) {
  const wave = data.wave === undefined ? undefined : `Wave ${data.wave + 1}`
  const turnCount = data.turns === undefined ? undefined : `${data.turns} turns`
  const details = [
    data.elapsed,
    data.model,
    data.kind === "dag" ? undefined : wave,
    data.turns === 0 ? undefined : turnCount,
  ].filter((value): value is string => value !== undefined)
  const accessibleDetails = [
    ...details,
    ...(data.kind === "dag" && wave !== undefined ? [wave] : []),
    ...(data.turns === 0 && turnCount !== undefined ? [turnCount] : []),
  ]
  return (
    <>
      <Handle type="target" position={Position.Top} />
      <button
        className={`graph-node graph-node--${data.status.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")}`}
        type="button"
        aria-label={`${data.label}, ${data.status}${accessibleDetails.length === 0 ? "" : `, ${accessibleDetails.join(", ")}`}`}
        aria-pressed={selected}
        data-testid="graph-node"
        data-node-id={id}
        disabled={data.selectable === false}
      >
        <span className="graph-node__state">{data.status}</span>
        <span className="graph-node__label">{data.label}</span>
        {details.length > 0 && <span className="graph-node__details">{details.join(" · ")}</span>}
        {data.lastTool !== undefined && data.lastTool !== null && (
          <span className="graph-node__activity">Latest tool: {data.lastTool}</span>
        )}
        {data.lastAssistant !== undefined && data.lastAssistant !== null && (
          <span className="graph-node__activity">{data.lastAssistant}</span>
        )}
        {data.lastError !== undefined && <span className="graph-node__error">{data.lastError}</span>}
        {data.critical === true && <span className="graph-node__critical">Critical path</span>}
      </button>
      <Handle type="source" position={Position.Bottom} />
    </>
  )
}

export function GraphCanvas({
  graph,
  bands = NO_GRAPH_BANDS,
  label,
  emptyMessage,
  onSelectNode,
  selectedNodeId = null,
}: GraphCanvasProps) {
  const canvasRef = useRef<HTMLElement>(null)
  const [viewMode, setViewMode] = useState<"focus" | "overview" | "manual">("focus")
  const [viewportZoom, setViewportZoom] = useState(1)
  const focusedNodes = useMemo(() => {
    const focusNodeId = graph.nodes[Math.floor(graph.nodes.length / 2)]?.id
    const focusEdge = graph.edges.find((edge) => edge.source === focusNodeId || edge.target === focusNodeId)
    const focusedNodeIds = new Set(focusEdge === undefined
      ? [focusNodeId]
      : [focusEdge.source, focusEdge.target])
    return graph.nodes.filter((node) => focusedNodeIds.has(node.id))
  }, [graph.edges, graph.nodes])
  const nodes = useMemo<(GraphNode | WaveBandNode)[]>(() => [
    ...bands.map((band): WaveBandNode => ({
      id: band.id,
      type: "wave",
      position: band.position,
      data: { label: band.label },
      draggable: false,
      selectable: false,
      style: { width: band.width, height: band.height, zIndex: -1 },
    })),
    ...graph.nodes.map((node): GraphNode => ({
      ...node,
      selected: node.id === selectedNodeId,
    })),
  ], [bands, graph.nodes, selectedNodeId])
  const edges = useMemo(() => [...graph.edges], [graph.edges])
  const initialFitViewOptions = useMemo(
    () => ({ nodes: focusedNodes, padding: 0.2, minZoom: 0.5, maxZoom: 1 }),
    [focusedNodes],
  )
  const onMoveEnd = useCallback<OnMove>((event, viewport) => {
    setViewportZoom(viewport.zoom)
    const canvas = canvasRef.current
    if (canvas === null) return
    const flow = canvas.querySelector(".react-flow")
    if (flow === null) return
    const bounds = flow.getBoundingClientRect()
    const flowNodes = [...flow.querySelectorAll(".react-flow__node")]
    const allNodesVisible = flowNodes.length === nodes.length && flowNodes.every((node) => {
      const nodeBounds = node.getBoundingClientRect()
      return nodeBounds.width > 0
        && nodeBounds.height > 0
        && nodeBounds.left >= bounds.left
        && nodeBounds.top >= bounds.top
        && nodeBounds.right <= bounds.right
        && nodeBounds.bottom <= bounds.bottom
    })
    setViewMode((current) => {
      if (allNodesVisible) return "overview"
      if (event !== null || current === "overview") return "manual"
      return current
    })
  }, [nodes.length])
  const overviewMode = graph.nodes.length > 100 && (viewMode === "overview" || viewportZoom < 0.25)
  if (graph.nodes.length === 0) {
    return <p className="graph-empty" role="status">{emptyMessage}</p>
  }
  return (
    <section
      ref={canvasRef}
      className={`graph-canvas${overviewMode ? " graph-canvas--overview" : ""}`}
      aria-label={label}
      data-testid="graph-canvas"
    >
      {focusedNodes.length < graph.nodes.length && (
        <p className="graph-canvas__guidance" role="status" data-testid="graph-view-guidance">
          {viewMode === "overview"
            ? `Overview: all ${graph.nodes.length} nodes. Zoom and pan to inspect details.`
            : viewMode === "manual"
              ? `Custom view of ${graph.nodes.length} nodes. Fit View restores the overview.`
              : focusedNodes.length === 1
                ? `Focus mode shows one node; ${graph.nodes.length} total. Fit View shows all; zoom to inspect.`
                : `Focus mode shows a connected pair; ${graph.nodes.length} total. Fit View shows all; zoom to inspect.`}
        </p>
      )}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={initialFitViewOptions}
        minZoom={0.01}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        onMoveEnd={onMoveEnd}
        onNodeClick={(_event, node) => {
          const graphNode = graph.nodes.find((item) => item.id === node.id)
          if (graphNode !== undefined) onSelectNode?.(graphNode)
        }}
        aria-label={label}
      >
        <Background color="var(--color-hairline)" gap={24} />
        <Controls showInteractive={false} fitViewOptions={FIT_VIEW_OPTIONS} />
      </ReactFlow>
    </section>
  )
}
