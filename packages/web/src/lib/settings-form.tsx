import type { UserSettings, UserSettingsInput } from "./user-model"

const OVERLAP_POLICIES = ["skip", "queue", "parallel"] as const
const MISFIRE_POLICIES = ["skip", "fire_once", "fire_all"] as const
const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const

function positiveInteger(form: FormData, name: string, current: number): number | undefined {
  const value = form.get(name)
  if (typeof value !== "string" || value.length === 0) return undefined
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new TypeError(`${name} must be a positive safe integer`)
  if (parsed === current) return undefined
  if (parsed < 1) throw new TypeError(`${name} must be a positive safe integer`)
  return parsed
}

function nonNegativeInteger(form: FormData, name: string, current: number): number | undefined {
  const value = form.get(name)
  if (typeof value !== "string" || value.length === 0) return undefined
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new TypeError(`${name} must be a non-negative safe integer`)
  if (parsed === current) return undefined
  if (parsed < 0) throw new TypeError(`${name} must be a non-negative safe integer`)
  return parsed
}

function factorValue(form: FormData, current: number): number | undefined {
  const value = form.get("loopBackoffFactor")
  if (typeof value !== "string" || value.length === 0) return undefined
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 1) throw new TypeError("loopBackoffFactor must be at least 1")
  return parsed === current ? undefined : parsed
}

export function patchFromSettingsForm(form: FormData, current: UserSettings): UserSettingsInput {
  const maxRunning = positiveInteger(form, "maxRunning", current.maxRunning)
  const maxRunningPerProject = positiveInteger(form, "maxRunningPerProject", current.maxRunningPerProject)
  const runTimeoutMs = positiveInteger(form, "runTimeoutMs", current.runTimeoutMs)
  const readBytes = positiveInteger(form, "readBytes", current.readBytes)
  const loopMaxIterations = positiveInteger(form, "loopMaxIterations", current.loopMaxIterations)
  const loopMaxWallMs = positiveInteger(form, "loopMaxWallMs", current.loopMaxWallMs)
  const loopMaxConsecutiveFailures = positiveInteger(
    form, "loopMaxConsecutiveFailures", current.loopMaxConsecutiveFailures,
  )
  const loopCheckTimeoutMs = positiveInteger(form, "loopCheckTimeoutMs", current.loopCheckTimeoutMs)
  const loopCadenceMs = nonNegativeInteger(form, "loopCadenceMs", current.loopCadenceMs)
  const loopBackoffInitialMs = positiveInteger(form, "loopBackoffInitialMs", current.loopBackoffInitialMs)
  const loopBackoffFactor = factorValue(form, current.loopBackoffFactor)
  const loopBackoffMaxMs = positiveInteger(form, "loopBackoffMaxMs", current.loopBackoffMaxMs)
  const loopCarryForwardBytes = nonNegativeInteger(form, "loopCarryForwardBytes", current.loopCarryForwardBytes)
  const overlapValue = form.get("defaultOverlap")
  const overlap = OVERLAP_POLICIES.find((item) => item === overlapValue)
  const misfireValue = form.get("defaultMisfire")
  const misfire = MISFIRE_POLICIES.find((item) => item === misfireValue)
  const reasoningValue = form.get("defaultReasoning")
  const reasoning = THINKING_LEVELS.find((item) => item === reasoningValue)
  const model = form.get("defaultModel")
  const timezone = form.get("timezone")
  if (overlap === undefined) throw new TypeError("defaultOverlap is unknown")
  if (misfire === undefined) throw new TypeError("defaultMisfire is unknown")
  if (reasoningValue !== "" && reasoning === undefined) throw new TypeError("defaultReasoning is unknown")
  return {
    ...(maxRunning === undefined ? {} : { maxRunning }),
    ...(maxRunningPerProject === undefined ? {} : { maxRunningPerProject }),
    ...(runTimeoutMs === undefined ? {} : { runTimeoutMs }),
    ...(readBytes === undefined ? {} : { readBytes }),
    ...(loopMaxIterations === undefined ? {} : { loopMaxIterations }),
    ...(loopMaxWallMs === undefined ? {} : { loopMaxWallMs }),
    ...(loopMaxConsecutiveFailures === undefined ? {} : { loopMaxConsecutiveFailures }),
    ...(loopCheckTimeoutMs === undefined ? {} : { loopCheckTimeoutMs }),
    ...(loopCadenceMs === undefined ? {} : { loopCadenceMs }),
    ...(loopBackoffInitialMs === undefined ? {} : { loopBackoffInitialMs }),
    ...(loopBackoffFactor === undefined ? {} : { loopBackoffFactor }),
    ...(loopBackoffMaxMs === undefined ? {} : { loopBackoffMaxMs }),
    ...(loopCarryForwardBytes === undefined ? {} : { loopCarryForwardBytes }),
    ...(overlap === current.defaultOverlap ? {} : { defaultOverlap: overlap }),
    ...(misfire === current.defaultMisfire ? {} : { defaultMisfire: misfire }),
    ...(typeof model !== "string" || model.trim() === "" || model === current.defaultModel
      ? {} : { defaultModel: model }),
    ...(reasoning === undefined || reasoning === current.defaultReasoning ? {} : { defaultReasoning: reasoning }),
    ...(typeof timezone !== "string" || timezone.trim() === "" || timezone === current.timezone
      ? {} : { timezone }),
  }
}

export function SettingsNumberField({ label, name, value, min = 1, step = 1 }: {
  readonly label: string
  readonly name: string
  readonly value: number
  readonly min?: number
  readonly step?: number | "any"
}) {
  return (
    <label className="grid min-w-0 gap-2 text-sm text-heading">
      {label}
      <input
        className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        data-testid={`settings-${name}`}
        type="number"
        min={min}
        step={step}
        required
        name={name}
        defaultValue={value}
      />
    </label>
  )
}
