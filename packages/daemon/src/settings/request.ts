import { ApiError } from "../api/errors"
import { MISFIRE_POLICIES, OVERLAP_POLICIES, THINKING_LEVELS } from "../core/types"
import type { UserSettings } from "../core/types"

const SETTING_KEYS = [
  "maxRunning",
  "maxRunningPerProject",
  "runTimeoutMs",
  "readBytes",
  "loopMaxIterations",
  "loopMaxWallMs",
  "loopMaxConsecutiveFailures",
  "loopCheckTimeoutMs",
  "loopCadenceMs",
  "loopBackoffInitialMs",
  "loopBackoffFactor",
  "loopBackoffMaxMs",
  "loopCarryForwardBytes",
  "defaultOverlap",
  "defaultMisfire",
  "defaultModel",
  "defaultReasoning",
  "timezone",
] as const

export type UserSettingsPatch = Partial<UserSettings>

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function record(value: unknown, label: string): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) {
    throw new ApiError("invalid_arguments", `${label} must be a JSON object`)
  }
  return value
}

function positiveInteger(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new ApiError("invalid_arguments", `${field} must be a positive safe integer`, { field })
  }
  return value
}

function validateTimezone(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ApiError("invalid_arguments", "timezone must be a valid IANA timezone", { field: "timezone" })
  }
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
  } catch (error) {
    if (error instanceof RangeError) {
      throw new ApiError("invalid_arguments", "timezone must be a valid IANA timezone", { field: "timezone" })
    }
    throw error
  }
  return value
}

function capped(
  value: unknown,
  field: string,
  cap: number,
  hardCapField: string,
): number {
  const parsed = positiveInteger(value, field)
  if (parsed > cap) {
    throw new ApiError("invalid_arguments", `${field} exceeds hardCaps.${hardCapField}`, {
      field,
      hardCap: cap,
      hardCapField,
    })
  }
  return parsed
}

function nonNegativeCapped(
  value: unknown,
  field: string,
  cap: number,
  hardCapField: string,
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError("invalid_arguments", `${field} must be a non-negative safe integer`, { field })
  }
  if (value > cap) {
    throw new ApiError("invalid_arguments", `${field} exceeds hardCaps.${hardCapField}`, {
      field,
      hardCap: cap,
      hardCapField,
    })
  }
  return value
}

export function parseUserSettingsPatch(body: unknown, hardCaps: {
  readonly maxRunning: number
  readonly maxRunningPerProject: number
  readonly loopMaxIterations: number
  readonly loopMaxWallMs: number
  readonly loopMaxConsecutiveFailures: number
  readonly loopCheckTimeoutMs: number
  readonly loopCadenceMs: number
  readonly loopBackoffMs: number
  readonly loopBackoffFactor: number
  readonly loopCarryForwardBytes: number
  readonly runTimeoutMs: number
  readonly readBytes: number
}): UserSettingsPatch {
  const input = record(body, "settings")
  const unknown = Object.keys(input).find((key) => !SETTING_KEYS.some((candidate) => candidate === key))
  if (unknown !== undefined) {
    throw new ApiError("invalid_arguments", `unknown user setting: ${unknown}`, { field: unknown })
  }
  const patch: {
    -readonly [Key in keyof UserSettings]?: UserSettings[Key]
  } = {}
  if (input.maxRunning !== undefined) patch.maxRunning = capped(input.maxRunning, "maxRunning", hardCaps.maxRunning, "maxRunning")
  if (input.maxRunningPerProject !== undefined) patch.maxRunningPerProject = capped(
    input.maxRunningPerProject, "maxRunningPerProject", hardCaps.maxRunningPerProject, "maxRunningPerProject",
  )
  if (input.runTimeoutMs !== undefined) patch.runTimeoutMs = capped(input.runTimeoutMs, "runTimeoutMs", hardCaps.runTimeoutMs, "runTimeoutMs")
  if (input.readBytes !== undefined) patch.readBytes = capped(input.readBytes, "readBytes", hardCaps.readBytes, "readBytes")
  if (input.loopMaxIterations !== undefined) patch.loopMaxIterations = capped(
    input.loopMaxIterations, "loopMaxIterations", hardCaps.loopMaxIterations, "loopMaxIterations",
  )
  if (input.loopMaxWallMs !== undefined) patch.loopMaxWallMs = capped(
    input.loopMaxWallMs, "loopMaxWallMs", hardCaps.loopMaxWallMs, "loopMaxWallMs",
  )
  if (input.loopMaxConsecutiveFailures !== undefined) patch.loopMaxConsecutiveFailures = capped(
    input.loopMaxConsecutiveFailures,
    "loopMaxConsecutiveFailures",
    hardCaps.loopMaxConsecutiveFailures,
    "loopMaxConsecutiveFailures",
  )
  if (input.loopCheckTimeoutMs !== undefined) patch.loopCheckTimeoutMs = capped(
    input.loopCheckTimeoutMs, "loopCheckTimeoutMs", hardCaps.loopCheckTimeoutMs, "loopCheckTimeoutMs",
  )
  if (input.loopCadenceMs !== undefined) patch.loopCadenceMs = nonNegativeCapped(
    input.loopCadenceMs, "loopCadenceMs", hardCaps.loopCadenceMs, "loopCadenceMs",
  )
  if (input.loopBackoffInitialMs !== undefined) patch.loopBackoffInitialMs = capped(
    input.loopBackoffInitialMs, "loopBackoffInitialMs", hardCaps.loopBackoffMs, "loopBackoffMs",
  )
  if (input.loopBackoffMaxMs !== undefined) patch.loopBackoffMaxMs = capped(
    input.loopBackoffMaxMs, "loopBackoffMaxMs", hardCaps.loopBackoffMs, "loopBackoffMs",
  )
  if (input.loopCarryForwardBytes !== undefined) patch.loopCarryForwardBytes = nonNegativeCapped(
    input.loopCarryForwardBytes,
    "loopCarryForwardBytes",
    hardCaps.loopCarryForwardBytes,
    "loopCarryForwardBytes",
  )
  if (input.loopBackoffFactor !== undefined) {
    const value = input.loopBackoffFactor
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
      throw new ApiError("invalid_arguments", "loopBackoffFactor must be a number greater than or equal to 1", {
        field: "loopBackoffFactor",
      })
    }
    if (value > hardCaps.loopBackoffFactor) {
      throw new ApiError("invalid_arguments", "loopBackoffFactor exceeds hardCaps.loopBackoffFactor", {
        field: "loopBackoffFactor",
        hardCap: hardCaps.loopBackoffFactor,
        hardCapField: "loopBackoffFactor",
      })
    }
    patch.loopBackoffFactor = value
  }
  if (input.defaultOverlap !== undefined) {
    const policy = OVERLAP_POLICIES.find((candidate) => candidate === input.defaultOverlap)
    if (policy === undefined) throw new ApiError("invalid_arguments", `defaultOverlap must be one of ${OVERLAP_POLICIES.join(", ")}`, { field: "defaultOverlap" })
    patch.defaultOverlap = policy
  }
  if (input.defaultMisfire !== undefined) {
    const policy = MISFIRE_POLICIES.find((candidate) => candidate === input.defaultMisfire)
    if (policy === undefined) throw new ApiError("invalid_arguments", `defaultMisfire must be one of ${MISFIRE_POLICIES.join(", ")}`, { field: "defaultMisfire" })
    patch.defaultMisfire = policy
  }
  if (input.defaultModel !== undefined) {
    if (typeof input.defaultModel !== "string" || input.defaultModel.trim().length === 0) {
      throw new ApiError("invalid_arguments", "defaultModel must be a non-empty string", { field: "defaultModel" })
    }
    patch.defaultModel = input.defaultModel
  }
  if (input.defaultReasoning !== undefined) {
    const level = THINKING_LEVELS.find((candidate) => candidate === input.defaultReasoning)
    if (level === undefined) {
      throw new ApiError("invalid_arguments", `defaultReasoning must be one of ${THINKING_LEVELS.join(", ")}`, { field: "defaultReasoning" })
    }
    patch.defaultReasoning = level
  }
  if (input.timezone !== undefined) patch.timezone = validateTimezone(input.timezone)
  return patch
}

