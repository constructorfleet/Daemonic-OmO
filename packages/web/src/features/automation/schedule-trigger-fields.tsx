import type { ScheduleTrigger } from "../../lib/automation-model"

export type ScheduleTriggerFieldsProps = {
  readonly trigger: ScheduleTrigger | undefined
  readonly cronError: string | null
}

export const fieldClass = "min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
export const labelClass = "grid gap-2 text-sm text-heading"
const timeZones = Intl.supportedValuesOf("timeZone")

function triggerDefaults(trigger: ScheduleTrigger | undefined) {
  if (trigger === undefined) return { expression: "", timeZone: undefined, everyMinutes: "", at: "" }
  switch (trigger.kind) {
    case "cron":
      return { expression: trigger.expr, timeZone: trigger.tz, everyMinutes: "", at: "" }
    case "interval":
      return { expression: "", timeZone: undefined, everyMinutes: trigger.everyMs / 60_000, at: "" }
    case "once":
      return { expression: "", timeZone: undefined, everyMinutes: "", at: dateInput(trigger.at) }
    default: {
      const unreachable: never = trigger
      throw new TypeError(`Unexpected trigger: ${JSON.stringify(unreachable)}`)
    }
  }
}

export function ScheduleTriggerFields({ trigger, cronError }: ScheduleTriggerFieldsProps) {
  const defaults = triggerDefaults(trigger)
  return (
    <fieldset className="grid gap-4 border-0 p-0">
      <legend className="mb-3 text-base font-semibold text-heading">Trigger</legend>
      <label className={labelClass}>Trigger type
        <select className={fieldClass} name="triggerKind" defaultValue={trigger?.kind ?? "cron"}>
          <option value="cron">Cron</option><option value="interval">Interval</option><option value="once">One time</option>
        </select>
      </label>
      <label className={labelClass}>Cron expression
        <input
          className={fieldClass}
          name="expr"
          placeholder="30 2 * * *"
          defaultValue={defaults.expression}
          aria-describedby={cronError === null ? undefined : "cron-validation-error"}
        />
        {cronError !== null && (
          <span id="cron-validation-error" className="text-sm text-error" role="alert">{cronError}</span>
        )}
      </label>
      <label className={labelClass}>Time zone
        <select className={fieldClass} name="tz" defaultValue={defaults.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}>
          {defaults.timeZone !== undefined && !timeZones.includes(defaults.timeZone) && (
            <option value={defaults.timeZone}>{defaults.timeZone}</option>
          )}
          {timeZones.map((zone) => <option value={zone} key={zone}>{zone}</option>)}
        </select>
      </label>
      <label className={labelClass}>Repeat every (minutes)
        <input className={fieldClass} name="everyMinutes" type="number" min="1" step="1" defaultValue={defaults.everyMinutes} />
      </label>
      <label className={labelClass}>Run once at
        <input className={fieldClass} name="at" type="datetime-local" defaultValue={defaults.at} />
      </label>
    </fieldset>
  )
}

function dateInput(value: string): string {
  const date = new Date(value)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}
