import { isRecord, requiredString } from "./api-model-primitives"
import type { ThinkingLevel } from "./api-model"

export const WEB_RUN_STATES = [
  "queued",
  "creating",
  "active",
  "settled",
  "evaluating",
  "closed",
  "kept",
] as const

export type WebRunState = (typeof WEB_RUN_STATES)[number]
export type RunTrigger = "schedule" | "loop" | "ad-hoc"

export type RunRecord = {
  readonly id: string
  readonly projectId: string
  readonly userId: string
  readonly state: WebRunState
  readonly outcome: string | null
  readonly scheduleId?: string
  readonly loopId?: string
  readonly spec: {
    readonly prompt: string
    readonly model?: string
    readonly thinking?: ThinkingLevel
  }
  readonly createdAt: string
  readonly updatedAt: string
  readonly activeAt?: string
  readonly endedAt?: string
  readonly branch?: string
  readonly worktreePath?: string
  readonly threadId?: string
  readonly sessionId?: string
  readonly orphanChildren: readonly {
    readonly taskId: string
    readonly sessionId: string
    readonly state: string
  }[]
  readonly errorDetail?: string
}

export type ThreadRecord = {
  readonly thread: string
  readonly name: string
  readonly cwd: string
  readonly state: "running" | "idle" | "inactive"
  readonly controls: readonly string[]
  readonly sessionId: string | null
  readonly runId?: string
  readonly projectId?: string
}

export type AuditRecord = {
  readonly id: string
  readonly at: string
  readonly userId: string
  readonly action: string
  readonly entityKind: string
  readonly entityId: string
  readonly detail: Readonly<Record<string, unknown>>
}

export type KillSwitchState = {
  readonly held: boolean
  readonly runs: readonly RunRecord[]
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  if (value !== undefined && typeof value !== "string") throw new TypeError(`API ${key} must be a string`)
  return typeof value === "string" ? value : undefined
}

function parseRun(value: unknown): RunRecord {
  if (!isRecord(value) || !isRecord(value["spec"])) throw new TypeError("API run must include a spec")
  const state = WEB_RUN_STATES.find((candidate) => candidate === value["state"])
  if (state === undefined) throw new TypeError("API run state is unknown")
  const spec = value["spec"]
  const prompt = requiredString(spec, "prompt")
  const model = optionalString(spec, "model")
  const thinking = optionalString(spec, "thinking")
  const levels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const
  const parsedThinking = levels.find((level) => level === thinking)
  if (thinking !== undefined && parsedThinking === undefined) {
    throw new TypeError("API run reasoning is unknown")
  }
  const scheduleId = optionalString(value, "scheduleId")
  const loopId = optionalString(value, "loopId")
  const activeAt = optionalString(value, "activeAt")
  const endedAt = optionalString(value, "endedAt")
  const branch = optionalString(value, "branch")
  const worktreePath = optionalString(value, "worktreePath")
  const threadId = optionalString(value, "threadId")
  const sessionId = optionalString(value, "sessionId")
  const errorDetail = optionalString(value, "errorDetail")
  const outcomeValue = value["outcome"]
  const outcome = (() => {
    if (outcomeValue === null) return null
    if (!isRecord(outcomeValue) || typeof outcomeValue["kind"] !== "string") {
      throw new TypeError("API run outcome is invalid")
    }
    return outcomeValue["kind"]
  })()
  const orphanChildren = value["orphanChildren"]
  if (!Array.isArray(orphanChildren)) throw new TypeError("API run orphanChildren must be an array")
  return {
    id: requiredString(value, "id"),
    projectId: requiredString(value, "projectId"),
    userId: requiredString(value, "userId"),
    state,
    outcome,
    ...(scheduleId === undefined ? {} : { scheduleId }),
    ...(loopId === undefined ? {} : { loopId }),
    spec: {
      prompt,
      ...(model === undefined ? {} : { model }),
      ...(parsedThinking === undefined ? {} : { thinking: parsedThinking }),
    },
    createdAt: requiredString(value, "createdAt"),
    updatedAt: requiredString(value, "updatedAt"),
    ...(activeAt === undefined ? {} : { activeAt }),
    ...(endedAt === undefined ? {} : { endedAt }),
    ...(branch === undefined ? {} : { branch }),
    ...(worktreePath === undefined ? {} : { worktreePath }),
    ...(threadId === undefined ? {} : { threadId }),
    ...(sessionId === undefined ? {} : { sessionId }),
    orphanChildren: orphanChildren.map((child) => {
      if (!isRecord(child)) throw new TypeError("API orphan child must be an object")
      return {
        taskId: requiredString(child, "taskId"),
        sessionId: requiredString(child, "sessionId"),
        state: requiredString(child, "state"),
      }
    }),
    ...(errorDetail === undefined ? {} : { errorDetail }),
  }
}

export function parseRunList(value: unknown): readonly RunRecord[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw new TypeError("API runs response must include items")
  return value["items"].map(parseRun)
}

export function parseRunDetail(value: unknown): RunRecord {
  return parseRun(value)
}

export function parseCancelledRun(value: unknown): RunRecord {
  if (!isRecord(value) || !isRecord(value["run"])) {
    throw new TypeError("API cancel response must include a run")
  }
  return parseRun(value["run"])
}

export function parseThreadList(value: unknown): readonly ThreadRecord[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw new TypeError("API threads response must include items")
  return value["items"].map((item): ThreadRecord => {
    if (!isRecord(item) || !Array.isArray(item["controls"])) throw new TypeError("API thread is invalid")
    const state = item["state"]
    if (state !== "running" && state !== "idle" && state !== "inactive") {
      throw new TypeError("API thread state is unknown")
    }
    const controls = item["controls"].filter((control): control is string => typeof control === "string")
    const sessionId = item["sessionId"]
    const runId = optionalString(item, "runId")
    const projectId = optionalString(item, "projectId")
    if (sessionId !== null && typeof sessionId !== "string") throw new TypeError("API thread sessionId is invalid")
    return {
      thread: requiredString(item, "thread"),
      name: requiredString(item, "name"),
      cwd: requiredString(item, "cwd"),
      state,
      controls,
      sessionId,
      ...(runId === undefined ? {} : { runId }),
      ...(projectId === undefined ? {} : { projectId }),
    }
  })
}

export function parseAuditList(value: unknown): readonly AuditRecord[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw new TypeError("API audit response must include items")
  return value["items"].map((item): AuditRecord => {
    if (!isRecord(item) || !isRecord(item["detail"])) throw new TypeError("API audit entry is invalid")
    const detail = item["detail"]
    return {
      id: requiredString(item, "id"),
      at: requiredString(item, "at"),
      userId: requiredString(item, "userId"),
      action: requiredString(item, "action"),
      entityKind: requiredString(item, "entityKind"),
      entityId: requiredString(item, "entityId"),
      detail,
    }
  })
}

export function parseKillSwitchState(value: unknown): KillSwitchState {
  if (!isRecord(value) || typeof value["held"] !== "boolean") {
    throw new TypeError("API kill switch response is invalid")
  }
  return { held: value["held"], runs: parseRunList({ items: value["runs"] }) }
}

export function runTrigger(run: RunRecord): RunTrigger {
  if (run.loopId !== undefined) return "loop"
  if (run.scheduleId !== undefined) return "schedule"
  return "ad-hoc"
}

export function runDuration(run: RunRecord, now = Date.now()): string {
  const start = Date.parse(run.activeAt ?? run.createdAt)
  const end = run.endedAt === undefined ? now : Date.parse(run.endedAt)
  const totalSeconds = Math.max(0, Math.floor((end - start) / 1_000))
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  return hours > 0 ? `${hours}h ${minutes}m` : minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`
}
