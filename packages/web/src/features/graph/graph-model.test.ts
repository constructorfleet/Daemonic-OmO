import { describe, expect, it } from "bun:test"
import { parseProjectTaskItem } from "../../lib/project-activity-model"
import type { ProjectTaskItem } from "../../lib/project-activity-model"
import { buildDagGraph } from "./dag-graph-model"
import { parseDagRecord, parseDagRuns } from "./dag-record-model"
import { layoutGraph } from "./graph-model"
import { buildTaskGraph } from "./task-graph-model"

function taskItem(
  taskId: string,
  parentSessionId: string,
  depth: number,
  status: string,
): ProjectTaskItem {
  return {
    id: taskId,
    kind: "task",
    rootSessionId: "root-session",
    depth,
    task: {
      task_id: taskId,
      parent_session_id: parentSessionId,
      root_session_id: "root-session",
      child_session_id: `session-${taskId}`,
      status,
      created_at: "2026-11-27T00:00:00.000Z",
      name: `Task ${taskId}`,
      model: "test-model",
    },
  }
}

function dagRun() {
  const nodes = Array.from({ length: 12 }, (_, index) => ({
    id: `node-${index + 1}`,
    label: `Node ${index + 1}`,
    state: index === 5 ? "failed" : index < 4 ? "completed" : "pending",
    route: { kind: "category", category: "quick" },
    dependsOn: index < 4 ? [] : [`node-${index - 3}`],
    ...(index === 5 ? { lastError: { message: "fixture failure" } } : {}),
  }))
  return {
    schemaVersion: 1,
    runId: "run-12",
    name: "Twelve node run",
    status: "failed",
    rootSessionId: "root-session",
    nodes,
    edges: nodes.slice(4).map((node, index) => ({ from: `node-${index + 1}`, to: node.id })),
    waves: [
      { index: 0, nodeIds: ["node-1", "node-2", "node-3", "node-4"] },
      { index: 1, nodeIds: ["node-5", "node-6", "node-7", "node-8"] },
      { index: 2, nodeIds: ["node-9", "node-10", "node-11", "node-12"] },
    ],
    criticalPath: ["node-4", "node-8", "node-12"],
    bottlenecks: [],
    diagnostics: [{ message: "One node failed" }],
    amendHistory: [{ generation: 1, at: "2026-11-27T00:00:00.000Z" }],
  }
}

describe("graph projection", () => {
  it("uses parsed child session ids to preserve task ancestry", () => {
    const parent = parseProjectTaskItem({
      id: "parent-task",
      kind: "task",
      rootSessionId: "root-session",
      depth: 1,
      task: {
        task_id: "parent-task",
        parent_session_id: "root-session",
        root_session_id: "root-session",
        child_session_id: "worker-session",
        status: "running",
        created_at: "2026-11-27T00:00:00.000Z",
      },
    })
    const child = parseProjectTaskItem({
      id: "child-task",
      kind: "task",
      rootSessionId: "root-session",
      depth: 1,
      task: {
        task_id: "child-task",
        parent_session_id: "worker-session",
        root_session_id: "root-session",
        status: "running",
        created_at: "2026-11-27T00:00:00.000Z",
      },
    })
    if (parent.kind !== "task" || child.kind !== "task") throw new TypeError("Expected parsed task records")
    expect(parent.task.child_session_id).toBe("worker-session")
    const graph = buildTaskGraph([
      { id: "main:root-session", kind: "main", rootSessionId: "root-session", depth: 0 },
      parent,
      child,
    ], 1_795_824_000_000)

    expect(graph.edges.map(({ source, target }) => [source, target])).toEqual([
      ["main:root-session", "parent-task"],
      ["parent-task", "child-task"],
    ])
  })

  it("connects task nodes by parent ancestry and retains task metadata", () => {
    const graph = buildTaskGraph([
      { id: "main:root-session", kind: "main", rootSessionId: "root-session", depth: 0 },
      taskItem("task-1", "root-session", 1, "running"),
      taskItem("task-2", "session-task-1", 2, "completed"),
    ], 1_795_824_000_000)

    expect(graph.nodes.map((node) => node.id)).toEqual(["main:root-session", "task-1", "task-2"])
    expect(graph.edges.map(({ source, target }) => [source, target])).toEqual([
      ["main:root-session", "task-1"],
      ["task-1", "task-2"],
    ])
    expect(graph.nodes[1]?.data).toMatchObject({
      label: "Task task-1",
      status: "running",
      model: "test-model",
    })
  })

  it("projects every DAG node, edge, wave, critical node, and diagnostic", () => {
    const run = parseDagRecord(dagRun())
    expect(run.kind).toBe("supported")
    if (run.kind !== "supported") return
    const graph = buildDagGraph(run.run, [{
      nodeId: "node-1",
      taskId: "task-1",
      turns: 4,
      lastTool: "read",
      lastAssistant: "Reviewed the input file.",
    }])

    expect(graph.nodes).toHaveLength(12)
    expect(graph.nodes.filter((node) => node.data.status === "failed")).toHaveLength(1)
    expect(graph.nodes.filter((node) => node.data.critical)).toHaveLength(3)
    expect(graph.edges).toHaveLength(8)
    expect(graph.waves).toHaveLength(3)
    expect(graph.diagnostics).toEqual([{ message: "One node failed" }])
    expect(graph.amendHistory).toHaveLength(1)
    expect(graph.nodes[0]?.data).toMatchObject({
      turns: 4,
      lastTool: "read",
      lastAssistant: "Reviewed the input file.",
    })
  })

  it("reports an unsupported schema version without discarding the notice", () => {
    expect(parseDagRecord({ ...dagRun(), schemaVersion: 7 })).toEqual({
      kind: "unsupported",
      schemaVersion: 7,
    })
  })

  it("parses invalid DAG counts without merging their causes", () => {
    expect(parseDagRuns({
      runs: [],
      invalidRuns: 3,
      unsupportedSchemaRuns: 1,
      unreadableRuns: 2,
    })).toEqual({
      runs: [],
      invalidRuns: 3,
      unsupportedSchemaRuns: 1,
      unreadableRuns: 2,
    })
  })

  it("wraps high-fanout task layers into a deterministic overview grid", () => {
    const items: ProjectTaskItem[] = [
      { id: "main:root-session", kind: "main", rootSessionId: "root-session", depth: 0 },
      ...Array.from({ length: 300 }, (_, index) =>
        taskItem(`task-${index}`, "root-session", 1, "running")),
    ]
    const graph = buildTaskGraph(items, 1_795_824_000_000)
    const positioned = layoutGraph(graph.nodes, graph.edges)
    const repeated = layoutGraph(graph.nodes, graph.edges)

    expect(positioned.nodes).toHaveLength(301)
    expect(positioned.nodes.map(({ id, position }) => [id, position])).toEqual(
      repeated.nodes.map(({ id, position }) => [id, position]),
    )
    expect(new Set(positioned.nodes.map(({ position }) => `${position.x},${position.y}`)).size).toBe(301)
    const firstTask = positioned.nodes.find((node) => node.id === "task-0")
    const lastTask = positioned.nodes.find((node) => node.id === "task-299")
    if (firstTask === undefined || lastTask === undefined) throw new TypeError("task overview nodes are missing")
    expect(firstTask.position.y).not.toBe(lastTask.position.y)
  })
})
