import { isRecord, requiredString } from "./api-model-primitives"

export type RunSpec = {
  readonly prompt: string
  readonly model?: string
  readonly reasoning?: string
  readonly timeoutMs?: number
}

export type ScheduleTrigger =
  | { readonly kind: "cron"; readonly expr: string; readonly tz: string }
  | { readonly kind: "interval"; readonly everyMs: number; readonly anchorAt?: string }
  | { readonly kind: "once"; readonly at: string }

export type Schedule = {
  readonly id: string
  readonly projectId: string
  readonly name: string
  readonly trigger: ScheduleTrigger
  readonly target: { readonly kind: "run"; readonly spec: RunSpec } | { readonly kind: "loop"; readonly template: Readonly<Record<string, unknown>> }
  readonly overlap: "skip" | "queue" | "parallel"
  readonly queueMax: number
  readonly misfire: "skip" | "fire_once" | "fire_all"
  readonly misfireGraceMs: number
  readonly endAt?: string
  readonly maxFires?: number
  readonly fireCount: number
  readonly state: "active" | "paused" | "completed" | "errored"
  readonly errorReason?: string
  readonly nextFireAt: number | null
  readonly revision: number
}

export type PreviewItem = {
  readonly at: string
  readonly local: string
  readonly offset: string
  readonly dstNote?: "gap_shifted" | "repeat_first" | "repeat_both"
}

export type DonePredicate = {
  readonly kind: "marker" | "goal" | "check"
  readonly command?: readonly string[]
  readonly timeoutMs?: number
}

export const LOOP_STATES = ["pending", "running", "waiting", "cancelling", "succeeded", "blocked", "exhausted", "failed", "cancelled"] as const
export type LoopState = (typeof LOOP_STATES)[number]

export type Loop = {
  readonly id: string
  readonly projectId: string
  readonly spec: RunSpec
  readonly doneWhen: readonly DonePredicate[]
  readonly maxIterations: number
  readonly maxWallMs?: number
  readonly maxConsecutiveFailures: number
  readonly cadenceMs: number
  readonly backoff: { readonly initialMs: number; readonly factor: number; readonly maxMs: number }
  readonly sessionMode: "fresh" | "continue"
  readonly carryForwardBytes: number
  readonly state: LoopState
  readonly iteration: number
  readonly consecutiveFailures: number
  readonly startedAt?: string
  readonly activeRunId?: string
  readonly nextIterationAt: number | null
  readonly endedAt?: string
  readonly stopReason?: string
  readonly errorDetail?: string
}

export type Run = {
  readonly id: string
  readonly projectId: string
  readonly scheduleId?: string
  readonly loopId?: string
  readonly iteration?: number
  readonly state: "queued" | "creating" | "active" | "settled" | "evaluating" | "closed" | "kept"
  readonly outcome: unknown
  readonly spec: RunSpec
  readonly createdAt: string
  readonly activeAt?: string
  readonly settledAt?: string
  readonly errorDetail?: string
}

export type ScheduleEvent = {
  readonly type: string
  readonly entityId: string
  readonly at: string
  readonly data: Readonly<Record<string, unknown>>
}

export type OmoSchedule = {
  readonly id: string
  readonly state: string
  readonly dueAt: number
  readonly everyMs: number | null
  readonly fireCount: number
  readonly lastFiredAt?: number | null
  readonly lastError?: string | null
  readonly promptPreview: string
  readonly sessionLink: string
  readonly projectId: string | null
  readonly sessionId: string
  readonly cancelled: boolean
}

export type OmoSchedules = {
  readonly schedules: readonly OmoSchedule[]
  readonly runners: { readonly live: number; readonly total: number }
  readonly willFire: boolean
  readonly invalidRecords: number
}

export function parseRunSpec(value: unknown): RunSpec {
  if (!isRecord(value)) throw new TypeError("API run spec must be an object")
  const timeoutMs = value["timeoutMs"]
  const model = value["model"]
  const reasoning = value["thinking"] ?? value["reasoning"]
  if (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isSafeInteger(timeoutMs))) {
    throw new TypeError("API run timeoutMs must be an integer")
  }
  if (model !== undefined && typeof model !== "string") throw new TypeError("API run model must be a string")
  if (reasoning !== undefined && typeof reasoning !== "string") throw new TypeError("API run reasoning must be a string")
  return {
    prompt: requiredString(value, "prompt"),
    ...(typeof model === "string" ? { model } : {}),
    ...(typeof reasoning === "string" ? { reasoning } : {}),
    ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed"
}
