import { useEffect, useMemo, useRef, useState } from "react"
import { buildDagGraph } from "./dag-graph-model"
import { layoutGraph } from "./graph-model"
import type { GraphNode } from "./graph-model"
import { buildTaskGraph } from "./task-graph-model"
import { GraphCanvas } from "./graph-canvas"
import { TranscriptDrawer } from "./transcript-drawer"
import { useGraphExplorer } from "./use-graph-explorer"
import type { GraphMode } from "./use-graph-explorer"
import { GraphDetails, GraphLegend } from "./graph-details"
import "./graph.css"

const MODES: readonly { readonly id: GraphMode; readonly label: string }[] = [
  { id: "tasks", label: "Task graph" },
  { id: "runs", label: "DAG runs" },
  { id: "definitions", label: "Saved definitions" },
]

function statusCounts(nodes: readonly { readonly state: string }[]): string {
  const states = ["completed", "running", "failed", "pending", "blocked", "scheduled", "paused", "cancelled", "skipped"]
  return states.flatMap((state) => {
    const count = nodes.filter((node) => node.state === state).length
    return count === 0 ? [] : [`${count} ${state}`]
  }).join(" · ")
}

export function GraphPageView() {
  const graph = useGraphExplorer()
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const wasDrawerOpen = useRef(false)
  const returnFocusNodeId = useRef<string | null>(null)
  const taskGraph = useMemo(() => {
    const projected = buildTaskGraph(graph.taskItems, Date.now())
    return layoutGraph(projected.nodes, projected.edges)
  }, [graph.taskItems])
  const dagGraph = useMemo(() => graph.dagRun === undefined
    ? null
    : buildDagGraph(graph.dagRun, graph.activity, graph.taskItems),
  [graph.activity, graph.dagRun, graph.taskItems])

  useEffect(() => {
    if (selectedNode !== null) {
      returnFocusNodeId.current = selectedNode.id
      wasDrawerOpen.current = true
    } else if (wasDrawerOpen.current) {
      const nodeId = returnFocusNodeId.current
      if (nodeId !== null) {
        document.querySelector<HTMLButtonElement>(
          `[data-testid="graph-node"][data-node-id="${CSS.escape(nodeId)}"]`,
        )?.focus()
      }
      wasDrawerOpen.current = false
    }
  }, [selectedNode])
  useEffect(() => {
    setSelectedNode(null)
  }, [graph.mode, graph.projectId, graph.runId])

  function selectNode(node: GraphNode): void {
    setSelectedNode(node)
  }

  function closeDrawer(): void {
    setSelectedNode(null)
  }

  return (
    <section className="graph-explorer" aria-label="Agent graph explorer" data-testid="graph-page">
      <div className="graph-toolbar">
        <label>
          Project
          <select
            aria-label="Project"
            value={graph.projectId ?? ""}
            onChange={(event) => graph.changeProject(event.currentTarget.value)}
          >
            {graph.projects.data?.projects.map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
        </label>
        <nav className="graph-tabs" aria-label="Graph mode">
          {MODES.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={graph.mode === item.id}
              onClick={() => graph.setMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      {graph.projects.isPending && <p className="graph-feedback" role="status">Loading projects…</p>}
      {graph.projects.error !== null && (
        <p className="graph-feedback" role="alert">Projects unavailable: {graph.projects.error.message}</p>
      )}
      {graph.selectedProject !== undefined && graph.mode === "tasks" && (
        <>
          {graph.tasks.isPending && <p className="graph-feedback" role="status">Loading task graph…</p>}
          {graph.tasks.error !== null && (
            <p className="graph-feedback" role="alert">Task graph unavailable: {graph.tasks.error.message}</p>
          )}
          {graph.tasks.data !== undefined && (
            <>
              <GraphCanvas
                key={`${graph.projectId}-tasks`}
                graph={taskGraph}
                label="Task ancestry graph"
                emptyMessage="No task records are available for this project."
                onSelectNode={selectNode}
                selectedNodeId={selectedNode?.id ?? null}
              />
              <GraphLegend />
            </>
          )}
        </>
      )}
      {graph.selectedProject !== undefined && graph.mode === "runs" && (
        <>
          {graph.dagRuns.isPending && <p className="graph-feedback" role="status">Loading DAG runs…</p>}
          {graph.dagRuns.error !== null && (
            <p className="graph-feedback" role="alert">DAG runs unavailable: {graph.dagRuns.error.message}</p>
          )}
          {graph.unsupportedSchemaRunCount > 0 && (
            <p className="graph-feedback" role="status" data-testid="unsupported-dag-notice">
              Unsupported DAG format: {graph.unsupportedSchemaRunCount} run{graph.unsupportedSchemaRunCount === 1 ? " has" : "s have"} an unsupported schema version.
            </p>
          )}
          {graph.unreadableRunCount > 0 && (
            <p className="graph-feedback" role="status" data-testid="unreadable-dag-notice">
              DAG run records unavailable: {graph.unreadableRunCount} record{graph.unreadableRunCount === 1 ? "" : "s"} could not be read.
            </p>
          )}
          {graph.dagRuns.data !== undefined && (
            <>
              {graph.runs.length > 0 && (
                <label className="graph-run-picker">
                  DAG run
                  <select
                    aria-label="DAG run"
                    value={graph.selectedRun?.runId ?? ""}
                    onChange={(event) => graph.setRunId(event.currentTarget.value)}
                  >
                    {graph.runs.map((run) => (
                      <option value={run.runId} key={run.runId}>
                        {run.name} · {run.status} · {run.nodes.length} nodes
                        {statusCounts(run.nodes).length > 0 ? ` · ${statusCounts(run.nodes)}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {graph.selectedRun !== undefined && (
                <>
                  <p className="graph-run-summary" data-testid="graph-run-counts">
                    {graph.selectedRun.name}: {graph.selectedRun.nodes.length} nodes
                    {statusCounts(graph.selectedRun.nodes).length > 0
                      ? ` · ${statusCounts(graph.selectedRun.nodes)}`
                      : ""}
                  </p>
                  {graph.dagDocument.isPending && <p className="graph-feedback" role="status">Loading live DAG activity…</p>}
                  {graph.dagDocument.error !== null && (
                    <p className="graph-feedback" role="alert">DAG activity unavailable: {graph.dagDocument.error.message}</p>
                  )}
                  {dagGraph !== null && (
                    <>
                      <GraphCanvas
                        key={`${graph.projectId}-${graph.selectedRun.runId}`}
                        graph={dagGraph}
                        bands={dagGraph.bands}
                        label={`${graph.selectedRun.name} DAG graph`}
                        emptyMessage="This DAG run has no nodes."
                        onSelectNode={selectNode}
                        selectedNodeId={selectedNode?.id ?? null}
                      />
                      <GraphLegend />
                      <GraphDetails
                        diagnostics={dagGraph.diagnostics}
                        amendHistory={dagGraph.amendHistory}
                      />
                    </>
                  )}
                </>
              )}
              {graph.runs.length === 0 && (
                <p className="graph-empty" role="status">No DAG runs are available for this project.</p>
              )}
            </>
          )}
        </>
      )}
      {graph.selectedProject !== undefined && graph.mode === "definitions" && (
        <>
          {graph.definitions.isPending && <p className="graph-feedback" role="status">Loading saved DAG definitions…</p>}
          {graph.definitions.error !== null && (
            <p className="graph-feedback" role="alert">Saved definitions unavailable: {graph.definitions.error.message}</p>
          )}
          {graph.definitions.data !== undefined && graph.definitions.data.length === 0 && (
            <p className="graph-empty" role="status">No saved DAG definitions are available for this project.</p>
          )}
          {graph.definitions.data !== undefined && graph.definitions.data.length > 0 && (
            <ul className="graph-definition-list">
              {graph.definitions.data.map((definition) => (
                <li key={definition.key}>
                  <h2>{definition.name}</h2>
                  <GraphCanvas
                    graph={definition.graph}
                    label={`${definition.name} saved DAG definition`}
                    emptyMessage="This definition has no nodes."
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {graph.projects.data?.projects.length === 0 && (
        <p className="graph-empty" role="status">No projects are available. Register a project to view agent graphs.</p>
      )}
      {selectedNode !== null && graph.projectId !== null && (
        <TranscriptDrawer
          node={selectedNode}
          projectId={graph.projectId}
          agentDirHash={graph.taskAgentDirHash}
          owningThread={graph.threads.find((thread) =>
            thread.sessionId === selectedNode.data.sessionId && thread.controls.includes("send"))?.thread}
          stream={graph.stream}
          onClose={closeDrawer}
        />
      )}
    </section>
  )
}
