import { isRecord, requiredString } from "../../lib/api-model-primitives"
import { assertNever } from "../../lib/project-activity-model"
import { layoutGraph } from "./graph-model"
import type { GraphBand, GraphLayout, GraphNode } from "./graph-model"

export type DagRun = {
  readonly runId: string
  readonly name: string
  readonly status: string
  readonly rootSessionId: string
  readonly nodes: readonly DagRunNode[]
  readonly edges: readonly { readonly from: string; readonly to: string }[]
  readonly waves: readonly { readonly index: number; readonly nodeIds: readonly string[] }[]
  readonly criticalPath: readonly string[]
  readonly diagnostics: readonly Readonly<Record<string, unknown>>[]
  readonly amendHistory: readonly Readonly<Record<string, unknown>>[]
}

export type DagRunNode = {
  readonly id: string
  readonly label: string
  readonly state: string
  readonly taskId?: string
  readonly model?: string
  readonly dependsOn: readonly string[]
  readonly lastError?: Readonly<Record<string, unknown>>
}

export type DagRecordResult =
  | { readonly kind: "supported"; readonly run: DagRun }
  | { readonly kind: "unsupported"; readonly schemaVersion: number }

export type DagRunsSnapshot = {
  readonly runs: readonly DagRun[]
  readonly invalidRuns: number
  readonly unsupportedSchemaRuns: number
  readonly unreadableRuns: number
}

export type DagLibraryDefinition = {
  readonly key: string
  readonly name: string
  readonly graph: GraphLayout
}

export type DagActivity = {
  readonly nodeId: string
  readonly taskId: string
  readonly turns: number
  readonly lastTool: string | null
  readonly lastAssistant: string | null
}

export type DagDocument = {
  readonly docId: string
  readonly epoch: number
  readonly rev: number
  readonly run: DagRun | null
  readonly activity: readonly DagActivity[]
}

export type GraphThread = {
  readonly thread: string
  readonly sessionId: string
  readonly controls: readonly string[]
}

export function parseProjectThreads(value: unknown): readonly GraphThread[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw new TypeError("Project threads response is invalid")
  return value["items"].flatMap((item) => {
    if (!isRecord(item) || typeof item["sessionId"] !== "string" || !Array.isArray(item["controls"])) return []
    return [{
      thread: requiredString(item, "thread"),
      sessionId: item["sessionId"],
      controls: item["controls"].filter((control): control is string => typeof control === "string"),
    }]
  })
}

export type DagGraph = GraphLayout & {
  readonly bands: readonly GraphBand[]
  readonly waves: DagRun["waves"]
  readonly diagnostics: DagRun["diagnostics"]
  readonly amendHistory: DagRun["amendHistory"]
}

function parseDagNode(value: unknown): DagRunNode {
  if (!isRecord(value)) throw new TypeError("DAG node must be an object")
  const dependsOn = Array.isArray(value["dependsOn"])
    ? value["dependsOn"].filter((item): item is string => typeof item === "string")
    : []
  const lastError = isRecord(value["lastError"]) ? value["lastError"] : undefined
  return {
    id: requiredString(value, "id"),
    label: typeof value["label"] === "string" ? value["label"] : requiredString(value, "id"),
    state: typeof value["state"] === "string" ? value["state"] : "pending",
    dependsOn,
    ...(typeof value["taskId"] === "string" ? { taskId: value["taskId"] } : {}),
    ...(typeof value["model"] === "string" ? { model: value["model"] } : {}),
    ...(lastError === undefined ? {} : { lastError }),
  }
}

function parseDagRun(value: Record<string, unknown>): DagRun {
  if (!Array.isArray(value["nodes"])) throw new TypeError("DAG run nodes must be an array")
  const nodes = value["nodes"].map(parseDagNode)
  const nodeIds = new Set(nodes.map((node) => node.id))
  const edges = Array.isArray(value["edges"])
    ? value["edges"].filter((edge): edge is { readonly from: string; readonly to: string } =>
      isRecord(edge) && typeof edge["from"] === "string" && nodeIds.has(edge["from"])
      && typeof edge["to"] === "string" && nodeIds.has(edge["to"]))
    : nodes.flatMap((node) => node.dependsOn
      .filter((parent) => nodeIds.has(parent))
      .map((parent) => ({ from: parent, to: node.id })))
  const waves = Array.isArray(value["waves"])
    ? value["waves"].flatMap((wave, index) => {
      if (!isRecord(wave)) return []
      const nodeIdsInWave = Array.isArray(wave["nodeIds"])
        ? wave["nodeIds"].filter((id): id is string => typeof id === "string" && nodeIds.has(id))
        : []
      const waveIndex = typeof wave["index"] === "number" ? wave["index"] : index
      return [{ index: waveIndex, nodeIds: nodeIdsInWave }]
    })
    : []
  return {
    runId: requiredString(value, "runId"),
    name: typeof value["name"] === "string" ? value["name"] : requiredString(value, "runId"),
    status: typeof value["status"] === "string" ? value["status"] : "unknown",
    rootSessionId: requiredString(value, "rootSessionId"),
    nodes,
    edges,
    waves,
    criticalPath: Array.isArray(value["criticalPath"])
      ? value["criticalPath"].filter((id): id is string => typeof id === "string" && nodeIds.has(id))
      : [],
    diagnostics: Array.isArray(value["diagnostics"]) ? value["diagnostics"].filter(isRecord) : [],
    amendHistory: Array.isArray(value["amendHistory"]) ? value["amendHistory"].filter(isRecord) : [],
  }
}

export function parseDagRecord(value: unknown): DagRecordResult {
  if (!isRecord(value)) throw new TypeError("DAG run must be an object")
  const schemaVersion = value["schemaVersion"]
  if (schemaVersion !== undefined && schemaVersion !== 1) {
    return { kind: "unsupported", schemaVersion: typeof schemaVersion === "number" ? schemaVersion : -1 }
  }
  return { kind: "supported", run: parseDagRun(value) }
}

export function parseDagRuns(value: unknown): DagRunsSnapshot {
  if (!isRecord(value) || !Array.isArray(value["runs"]) ||
    typeof value["invalidRuns"] !== "number" || !Number.isSafeInteger(value["invalidRuns"]) ||
    value["invalidRuns"] < 0 ||
    typeof value["unsupportedSchemaRuns"] !== "number" ||
    !Number.isSafeInteger(value["unsupportedSchemaRuns"]) || value["unsupportedSchemaRuns"] < 0 ||
    typeof value["unreadableRuns"] !== "number" ||
    !Number.isSafeInteger(value["unreadableRuns"]) || value["unreadableRuns"] < 0 ||
    value["invalidRuns"] !== value["unsupportedSchemaRuns"] + value["unreadableRuns"]) {
    throw new TypeError("DAG runs response is invalid")
  }
  const runs = value["runs"].flatMap((entry) => {
    const parsed = parseDagRecord(entry)
    return parsed.kind === "supported" ? [parsed.run] : []
  })
  return {
    runs,
    invalidRuns: value["invalidRuns"],
    unsupportedSchemaRuns: value["unsupportedSchemaRuns"],
    unreadableRuns: value["unreadableRuns"],
  }
}

export function parseDagLibrary(value: unknown): readonly DagLibraryDefinition[] {
  if (!isRecord(value) || !Array.isArray(value["definitions"])) {
    throw new TypeError("DAG library response is invalid")
  }
  return value["definitions"].flatMap((entry) => {
    if (!isRecord(entry) || typeof entry["key"] !== "string" || typeof entry["name"] !== "string" ||
      !Array.isArray(entry["nodes"])) return []
    const rawNodes = entry["nodes"].filter(isRecord)
    const nodes = rawNodes.flatMap((node) => {
      if (typeof node["id"] !== "string") return []
      return [{
        id: node["id"],
        label: typeof node["label"] === "string" ? node["label"] : node["id"],
        state: "saved",
        route: { kind: "category", category: typeof node["category"] === "string" ? node["category"] : "unspecified" },
        dependsOn: Array.isArray(node["dependsOn"])
          ? node["dependsOn"].filter((id): id is string => typeof id === "string")
          : [],
      }]
    })
    const dag = parseDagRun({
      runId: entry["key"],
      name: entry["name"],
      status: "saved",
      rootSessionId: "saved-definition",
      nodes,
    })
    return [{
      key: entry["key"],
      name: entry["name"],
      graph: layoutGraph(
        dag.nodes.map((node): GraphNode => ({
          id: node.id,
          type: "graph",
          position: { x: 0, y: 0 },
          data: {
            label: node.label,
            status: "saved",
            kind: "dag",
            selectable: false,
            ...(node.model === undefined ? {} : { model: node.model }),
          },
        })),
        dag.edges.map((edge) => ({
          id: `${edge.from}->${edge.to}`,
          source: edge.from,
          target: edge.to,
        })),
      ),
    }]
  })
}

export function parseDagDocument(value: unknown): DagDocument {
  if (!isRecord(value) || !isRecord(value["snapshot"]) || typeof value["epoch"] !== "number" ||
    !Number.isSafeInteger(value["epoch"]) || value["epoch"] < 0 ||
    typeof value["rev"] !== "number" || !Number.isSafeInteger(value["rev"]) || value["rev"] < 0) {
    throw new TypeError("DAG document is invalid")
  }
  const snapshot = value["snapshot"]
  const runValue = snapshot["run"]
  let run: DagRun | null = null
  if (runValue !== null) {
    const parsed = parseDagRecord(runValue)
    switch (parsed.kind) {
      case "supported":
        run = parsed.run
        break
      case "unsupported":
        break
      default:
        assertNever(parsed)
    }
  }
  const activity = Array.isArray(snapshot["activity"])
    ? snapshot["activity"].flatMap((item) => {
      if (!isRecord(item) || typeof item["turns"] !== "number") return []
      return [{
        nodeId: requiredString(item, "nodeId"),
        taskId: requiredString(item, "taskId"),
        turns: item["turns"],
        lastTool: typeof item["lastTool"] === "string" ? item["lastTool"] : null,
        lastAssistant: typeof item["lastAssistant"] === "string" ? item["lastAssistant"] : null,
      }]
    })
    : []
  return {
    docId: requiredString(value, "docId"),
    epoch: value["epoch"],
    rev: value["rev"],
    run,
    activity,
  }
}

