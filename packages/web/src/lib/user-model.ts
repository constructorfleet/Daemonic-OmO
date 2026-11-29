import { isRecord, requiredString } from "./api-model-primitives"
import type { ThinkingLevel } from "./api-model"

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const

export type UserSettings = {
  readonly maxRunning: number
  readonly maxRunningPerProject: number
  readonly runTimeoutMs: number
  readonly readBytes: number
  readonly loopMaxIterations: number
  readonly loopMaxWallMs: number
  readonly loopMaxConsecutiveFailures: number
  readonly loopCheckTimeoutMs: number
  readonly loopCadenceMs: number
  readonly loopBackoffInitialMs: number
  readonly loopBackoffFactor: number
  readonly loopBackoffMaxMs: number
  readonly loopCarryForwardBytes: number
  readonly defaultOverlap: "skip" | "queue" | "parallel"
  readonly defaultMisfire: "skip" | "fire_once" | "fire_all"
  readonly defaultModel?: string
  readonly defaultReasoning?: ThinkingLevel
  readonly timezone: string
}

export type UserSettingsInput = Partial<UserSettings>

export type AdminProvider = {
  readonly provider: string
  readonly ready: boolean
}

export type AdminUser = {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly role: "admin" | "member"
  readonly agentDir: string
  readonly allowedRoots: readonly string[]
  readonly lastLoginAt: string | null
  readonly providers: readonly AdminProvider[]
}

export type AdminUserPatch = {
  readonly role?: "admin" | "member"
  readonly agentDir?: string
  readonly allowedRoots?: readonly string[]
}

function integer(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError(`API user settings.${field} must be an integer`)
  }
  return value
}

export function parseUserSettings(value: unknown): UserSettings {
  if (!isRecord(value)) throw new TypeError("API user settings must be an object")
  const integerKeys = [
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
    "loopBackoffMaxMs",
    "loopCarryForwardBytes",
  ] as const
  for (const key of integerKeys) {
    integer(value[key], key)
  }
  const factor = value["loopBackoffFactor"]
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor < 1) {
    throw new TypeError("API user settings.loopBackoffFactor must be at least 1")
  }
  const overlap = value["defaultOverlap"]
  const misfire = value["defaultMisfire"]
  const reasoning = value["defaultReasoning"]
  if (overlap !== "skip" && overlap !== "queue" && overlap !== "parallel") {
    throw new TypeError("API user settings.defaultOverlap is unknown")
  }
  if (misfire !== "skip" && misfire !== "fire_once" && misfire !== "fire_all") {
    throw new TypeError("API user settings.defaultMisfire is unknown")
  }
  const timezone = value["timezone"]
  if (typeof timezone !== "string") throw new TypeError("API user settings.timezone must be a string")
  const model = value["defaultModel"]
  if (model !== undefined && typeof model !== "string") throw new TypeError("API user settings.defaultModel must be a string")
  if (reasoning !== undefined && !THINKING_LEVELS.some((level) => level === reasoning)) {
    throw new TypeError("API user settings.defaultReasoning is unknown")
  }
  const level = THINKING_LEVELS.find((candidate) => candidate === reasoning)
  return {
    maxRunning: integer(value["maxRunning"], "maxRunning"),
    maxRunningPerProject: integer(value["maxRunningPerProject"], "maxRunningPerProject"),
    runTimeoutMs: integer(value["runTimeoutMs"], "runTimeoutMs"),
    readBytes: integer(value["readBytes"], "readBytes"),
    loopMaxIterations: integer(value["loopMaxIterations"], "loopMaxIterations"),
    loopMaxWallMs: integer(value["loopMaxWallMs"], "loopMaxWallMs"),
    loopMaxConsecutiveFailures: integer(value["loopMaxConsecutiveFailures"], "loopMaxConsecutiveFailures"),
    loopCheckTimeoutMs: integer(value["loopCheckTimeoutMs"], "loopCheckTimeoutMs"),
    loopCadenceMs: integer(value["loopCadenceMs"], "loopCadenceMs"),
    loopBackoffInitialMs: integer(value["loopBackoffInitialMs"], "loopBackoffInitialMs"),
    loopBackoffFactor: factor,
    loopBackoffMaxMs: integer(value["loopBackoffMaxMs"], "loopBackoffMaxMs"),
    loopCarryForwardBytes: integer(value["loopCarryForwardBytes"], "loopCarryForwardBytes"),
    defaultOverlap: overlap,
    defaultMisfire: misfire,
    timezone,
    ...(typeof model === "string" ? { defaultModel: model } : {}),
    ...(level === undefined ? {} : { defaultReasoning: level }),
  }
}

export function parseAdminUsers(value: unknown): readonly AdminUser[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) {
    throw new TypeError("API admin users response must include items")
  }
  return value["items"].map((item): AdminUser => {
    if (!isRecord(item) || !Array.isArray(item["allowedRoots"]) || !Array.isArray(item["providers"])) {
      throw new TypeError("API admin user is invalid")
    }
    const role = item["role"]
    const lastLoginAt = item["lastLoginAt"]
    const rawRoots = item["allowedRoots"]
    const providers = item["providers"]
    if ((role !== "admin" && role !== "member") ||
      (lastLoginAt !== null && typeof lastLoginAt !== "string")) {
      throw new TypeError("API admin user fields are invalid")
    }
    const allowedRoots: string[] = []
    for (const root of rawRoots) {
      if (typeof root !== "string") throw new TypeError("API admin user allowedRoots is invalid")
      allowedRoots.push(root)
    }
    return {
      id: requiredString(item, "id"),
      name: requiredString(item, "name"),
      email: requiredString(item, "email"),
      role,
      agentDir: requiredString(item, "agentDir"),
      allowedRoots,
      lastLoginAt,
      providers: providers.map((provider): AdminProvider => {
        if (!isRecord(provider) || typeof provider["ready"] !== "boolean") {
          throw new TypeError("API admin provider readiness is invalid")
        }
        return { provider: requiredString(provider, "provider"), ready: provider["ready"] }
      }),
    }
  })
}
