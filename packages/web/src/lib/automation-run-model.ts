import { isRecord, requiredInteger, requiredString } from "./api-model-primitives"
import { parseRunSpec } from "./automation-model"
import { LOOP_STATES } from "./automation-model"
import type { Loop, Run } from "./automation-model"

const RUN_STATES = ["queued", "creating", "active", "settled", "evaluating", "closed", "kept"] as const

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`API ${label} must be a non-negative integer`)
  }
  return value
}

export function parseLoop(value: unknown): Loop {
  if (!isRecord(value)) throw new TypeError("API loop must be an object")
  const backoff = value["backoff"]
  const predicates = value["doneWhen"]
  if (!isRecord(backoff) || !Array.isArray(predicates)) throw new TypeError("API loop template is invalid")
  const maxWallMs = value["maxWallMs"]
  if (maxWallMs !== undefined && typeof maxWallMs !== "number") throw new TypeError("API loop maxWallMs must be numeric")
  const activeRunId = value["activeRunId"]
  const startedAt = value["startedAt"]
  const endedAt = value["endedAt"]
  const stopReason = value["stopReason"]
  const errorDetail = value["errorDetail"]
  const sessionMode = value["sessionMode"]
  const state = LOOP_STATES.find((candidate) => candidate === value["state"])
  const factor = backoff["factor"]
  if (sessionMode !== "fresh" && sessionMode !== "continue") throw new TypeError("API loop sessionMode is unknown")
  if (state === undefined) throw new TypeError("API loop state is unknown")
  if (typeof factor !== "number" || !Number.isFinite(factor)) throw new TypeError("API loop backoff factor is invalid")
  return {
    id: requiredString(value, "id"), projectId: requiredString(value, "projectId"),
    spec: parseRunSpec(value["spec"]),
    doneWhen: predicates.map((predicate) => {
      if (!isRecord(predicate) || (predicate["kind"] !== "marker" && predicate["kind"] !== "goal" && predicate["kind"] !== "check")) {
        throw new TypeError("API loop predicate is invalid")
      }
      const command = predicate["command"]
      const timeoutMs = predicate["timeoutMs"]
      if (command !== undefined && (!Array.isArray(command) || command.some((part) => typeof part !== "string"))) {
        throw new TypeError("API loop check command is invalid")
      }
      if (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isSafeInteger(timeoutMs))) {
        throw new TypeError("API loop check timeout is invalid")
      }
      const parsedCommand = Array.isArray(command) ? command.map((part) => {
        if (typeof part !== "string") throw new TypeError("API loop check command is invalid")
        return part
      }) : undefined
      return {
        kind: predicate["kind"],
        ...(parsedCommand === undefined ? {} : { command: parsedCommand }),
        ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
      }
    }),
    maxIterations: requiredInteger(value, "maxIterations"),
    ...(typeof maxWallMs === "number" ? { maxWallMs } : {}),
    maxConsecutiveFailures: requiredInteger(value, "maxConsecutiveFailures"),
    cadenceMs: requiredInteger(value, "cadenceMs"),
    backoff: {
      initialMs: requiredInteger(backoff, "initialMs"),
      factor,
      maxMs: requiredInteger(backoff, "maxMs"),
    },
    sessionMode, carryForwardBytes: requiredInteger(value, "carryForwardBytes"),
    state, iteration: requiredInteger(value, "iteration"),
    consecutiveFailures: requiredInteger(value, "consecutiveFailures"),
    ...(typeof startedAt === "string" ? { startedAt } : {}),
    ...(typeof activeRunId === "string" ? { activeRunId } : {}),
    nextIterationAt: value["nextIterationAt"] === null ? null : nonNegative(value["nextIterationAt"], "loop.nextIterationAt"),
    ...(typeof endedAt === "string" ? { endedAt } : {}),
    ...(typeof stopReason === "string" ? { stopReason } : {}),
    ...(typeof errorDetail === "string" ? { errorDetail } : {}),
  }
}

export function parseRun(value: unknown): Run {
  if (!isRecord(value)) throw new TypeError("API run must be an object")
  const scheduleId = value["scheduleId"]
  const loopId = value["loopId"]
  const activeAt = value["activeAt"]
  const settledAt = value["settledAt"]
  const errorDetail = value["errorDetail"]
  const iteration = value["iteration"]
  const state = RUN_STATES.find((candidate) => candidate === value["state"])
  if ((scheduleId !== undefined && typeof scheduleId !== "string") ||
    (loopId !== undefined && typeof loopId !== "string") ||
    (activeAt !== undefined && typeof activeAt !== "string") ||
    (settledAt !== undefined && typeof settledAt !== "string") ||
    (errorDetail !== undefined && typeof errorDetail !== "string")) {
    throw new TypeError("API run has invalid optional fields")
  }
  if (state === undefined) throw new TypeError("API run state is unknown")
  if (iteration !== undefined && typeof iteration !== "number") throw new TypeError("API run iteration must be numeric")
  return {
    id: requiredString(value, "id"), projectId: requiredString(value, "projectId"),
    ...(typeof scheduleId === "string" ? { scheduleId } : {}),
    ...(typeof loopId === "string" ? { loopId } : {}),
    ...(typeof iteration === "number" ? { iteration } : {}),
    state, outcome: value["outcome"],
    spec: parseRunSpec(value["spec"]), createdAt: requiredString(value, "createdAt"),
    ...(typeof activeAt === "string" ? { activeAt } : {}),
    ...(typeof settledAt === "string" ? { settledAt } : {}),
    ...(typeof errorDetail === "string" ? { errorDetail } : {}),
  }
}
