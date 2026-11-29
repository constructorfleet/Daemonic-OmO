import { isRecord, requiredInteger, requiredString } from "./api-model-primitives"
import { parseRunSpec } from "./automation-model"
import type { PreviewItem, Schedule, ScheduleTrigger } from "./automation-model"

function nonNegative(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`API ${label} must be a non-negative integer`)
  }
  return value
}

function parseTrigger(value: unknown): ScheduleTrigger {
  if (!isRecord(value)) throw new TypeError("API schedule trigger must be an object")
  switch (value["kind"]) {
    case "cron":
      return { kind: "cron", expr: requiredString(value, "expr"), tz: requiredString(value, "tz") }
    case "interval":
      return {
        kind: "interval",
        everyMs: requiredInteger(value, "everyMs"),
        ...(typeof value["anchorAt"] === "string" ? { anchorAt: value["anchorAt"] } : {}),
      }
    case "once":
      return { kind: "once", at: requiredString(value, "at") }
    default:
      throw new TypeError("API schedule trigger kind is unknown")
  }
}

export function parseSchedule(value: unknown): Schedule {
  if (!isRecord(value)) throw new TypeError("API schedule must be an object")
  const state = value["state"]
  const overlap = value["overlap"]
  const misfire = value["misfire"]
  const target = value["target"]
  if (state !== "active" && state !== "paused" && state !== "completed" && state !== "errored") throw new TypeError("API schedule state is unknown")
  if (overlap !== "skip" && overlap !== "queue" && overlap !== "parallel") throw new TypeError("API overlap policy is unknown")
  if (misfire !== "skip" && misfire !== "fire_once" && misfire !== "fire_all") throw new TypeError("API misfire policy is unknown")
  if (!isRecord(target) || (target["kind"] !== "run" && target["kind"] !== "loop")) throw new TypeError("API schedule target is invalid")
  const projectId = requiredString(value, "projectId")
  const errorReason = value["errorReason"]
  if (errorReason !== undefined && typeof errorReason !== "string") throw new TypeError("API schedule errorReason must be a string")
  let parsedTarget: Schedule["target"]
  if (target["kind"] === "run") {
    parsedTarget = { kind: "run", spec: parseRunSpec(target["spec"]) }
  } else {
    const loopTemplate = target["template"]
    if (!isRecord(loopTemplate)) throw new TypeError("API schedule loop template is invalid")
    parsedTarget = { kind: "loop", template: loopTemplate }
  }
  return {
    id: requiredString(value, "id"), projectId, name: requiredString(value, "name"),
    trigger: parseTrigger(value["trigger"]),
    target: parsedTarget,
    overlap, queueMax: requiredInteger(value, "queueMax"), misfire,
    misfireGraceMs: requiredInteger(value, "misfireGraceMs"),
    ...(typeof value["endAt"] === "string" ? { endAt: value["endAt"] } : {}),
    ...(typeof value["maxFires"] === "number" ? { maxFires: value["maxFires"] } : {}),
    fireCount: requiredInteger(value, "fireCount"), state,
    ...(typeof errorReason === "string" ? { errorReason } : {}),
    nextFireAt: value["nextFireAt"] === null ? null : nonNegative(value["nextFireAt"], "schedule.nextFireAt"),
    revision: requiredInteger(value, "revision"),
  }
}

export function parsePreviewItems(value: unknown): readonly PreviewItem[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw new TypeError("API preview must include items")
  return value["items"].map((entry) => {
    if (!isRecord(entry)) throw new TypeError("API preview item must be an object")
    const dstNote = entry["dstNote"]
    if (dstNote !== undefined && dstNote !== "gap_shifted" && dstNote !== "repeat_first" && dstNote !== "repeat_both") {
      throw new TypeError("API preview DST note is unknown")
    }
    return {
      at: requiredString(entry, "at"), local: requiredString(entry, "local"), offset: requiredString(entry, "offset"),
      ...(typeof dstNote === "string" ? { dstNote } : {}),
    }
  })
}
