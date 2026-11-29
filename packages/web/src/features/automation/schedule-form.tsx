import { useState, type FormEvent } from "react"
import type { AutomationApi } from "../../lib/automation-api"
import { isRecord } from "../../lib/api-model"
import { errorMessage } from "../../lib/automation-model"
import type { Schedule, ScheduleTrigger } from "../../lib/automation-model"
import { INVALID_CRON_MESSAGE, isInvalidCronError } from "./schedule-validation"
import { fieldClass, labelClass, ScheduleTriggerFields } from "./schedule-trigger-fields"

type ScheduleFormProps = {
  readonly projectId: string
  readonly api: AutomationApi
  readonly schedule?: Schedule
  readonly previewError: unknown
  readonly onTriggerChange: (trigger: ScheduleTrigger | null) => void
  readonly onCreated: (schedule: Schedule) => void
}

function optionalNumber(form: FormData, name: string): number | undefined {
  const raw = form.get(name)
  if (typeof raw !== "string" || raw.trim().length === 0) return undefined
  return Number(raw)
}

function text(form: FormData, name: string): string {
  const value = form.get(name)
  return typeof value === "string" ? value.trim() : ""
}

function dateInput(value: string | undefined): string {
  if (value === undefined) return ""
  const date = new Date(value)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function makeTrigger(form: FormData, schedule?: Schedule): ScheduleTrigger {
  const kind = text(form, "triggerKind")
  if (kind === "cron") return { kind: "cron", expr: text(form, "expr"), tz: text(form, "tz") }
  if (kind === "once") return { kind: "once", at: new Date(text(form, "at")).toISOString() }
  const minutes = Number(text(form, "everyMinutes"))
  return {
    kind: "interval",
    everyMs: minutes * 60_000,
    ...(schedule?.trigger.kind === "interval" && schedule.trigger.anchorAt !== undefined
      ? { anchorAt: schedule.trigger.anchorAt }
      : {}),
  }
}

function makeBody(form: FormData, schedule?: Schedule): Readonly<Record<string, unknown>> {
  const prompt = text(form, "prompt")
  const model = text(form, "model")
  const reasoning = text(form, "reasoning")
  const timeoutMs = optionalNumber(form, "timeoutMs")
  const maxIterations = optionalNumber(form, "maxIterations")
  const maxWallMs = optionalNumber(form, "maxWallMs")
  const maxConsecutiveFailures = optionalNumber(form, "maxConsecutiveFailures")
  const cadenceMs = optionalNumber(form, "cadenceMs")
  const carryForwardBytes = optionalNumber(form, "carryForwardBytes")
  const backoffInitialMs = optionalNumber(form, "backoffInitialMs")
  const backoffMaxMs = optionalNumber(form, "backoffMaxMs")
  const backoffFactor = text(form, "backoffFactor")
  const existingTemplate = schedule?.target.kind === "loop" ? schedule.target.template : undefined
  const spec = {
    prompt,
    ...(model.length === 0 ? {} : { model }),
    ...(reasoning.length === 0 ? {} : { reasoning }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }
  const targetKind = text(form, "targetKind")
  const doneKind = text(form, "doneKind")
  const checkTimeoutMs = optionalNumber(form, "checkTimeoutMs")
  const template = {
    ...spec,
    doneWhen: [{
      kind: doneKind,
      ...(doneKind === "check" ? {
        command: [text(form, "checkCommand")],
        ...(checkTimeoutMs === undefined ? {} : { timeoutMs: checkTimeoutMs }),
      } : {}),
    }],
    ...(maxIterations === undefined ? {} : { maxIterations }),
    ...(maxWallMs === undefined ? {} : { maxWallMs }),
    ...(maxConsecutiveFailures === undefined ? {} : { maxConsecutiveFailures }),
    ...(cadenceMs === undefined ? {} : { cadenceMs }),
    ...(carryForwardBytes === undefined ? {} : { carryForwardBytes }),
    ...(backoffInitialMs === undefined && backoffMaxMs === undefined && backoffFactor.length === 0 ? {} : {
      backoff: {
        ...(backoffInitialMs === undefined ? {} : { initialMs: backoffInitialMs }),
        ...(backoffMaxMs === undefined ? {} : { maxMs: backoffMaxMs }),
        ...(backoffFactor.length === 0 ? {} : { factor: Number(backoffFactor) }),
      },
    }),
    sessionMode: text(form, "sessionMode") || (existingTemplate?.["sessionMode"] === "continue" ? "continue" : "fresh"),
  }
  const endAt = text(form, "endAt")
  const maxFires = optionalNumber(form, "maxFires")
  const overlap = text(form, "overlap")
  const misfire = text(form, "misfire")
  const body: Record<string, unknown> = {
    name: text(form, "name"),
    trigger: makeTrigger(form, schedule),
    target: targetKind === "loop" ? { kind: "loop", template } : { kind: "run", spec },
    ...(overlap.length === 0 ? {} : { overlap }),
    ...(optionalNumber(form, "queueMax") === undefined ? {} : { queueMax: optionalNumber(form, "queueMax") }),
    ...(misfire.length === 0 ? {} : { misfire }),
    ...(optionalNumber(form, "misfireGraceMs") === undefined ? {} : { misfireGraceMs: optionalNumber(form, "misfireGraceMs") }),
    ...(optionalNumber(form, "maxCatchup") === undefined ? {} : { maxCatchup: optionalNumber(form, "maxCatchup") }),
  }
  if (endAt.length > 0) body["endAt"] = new Date(endAt).toISOString()
  else if (schedule !== undefined) body["endAt"] = null
  if (maxFires !== undefined) body["maxFires"] = maxFires
  else if (schedule !== undefined) body["maxFires"] = null
  return body
}

export function ScheduleForm({ projectId, api, schedule, previewError, onTriggerChange, onCreated }: ScheduleFormProps) {
  const initialTarget = schedule?.target.kind ?? "run"
  const [targetKind, setTargetKind] = useState<"run" | "loop">(initialTarget)
  const [error, setError] = useState<string | null>(null)
  const [cronError, setCronError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const fieldCronError = isInvalidCronError(previewError)
    ? INVALID_CRON_MESSAGE
    : cronError

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setSaving(true)
    setError(null)
    setCronError(null)
    try {
      const body = makeBody(new FormData(event.currentTarget), schedule)
      const result = schedule === undefined
        ? await api.createSchedule(projectId, body)
        : await api.updateSchedule(schedule.id, { ...body, revision: schedule.revision })
      onCreated(result)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      if (isInvalidCronError(cause)) setCronError(cause.message)
      else setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  function changeDraft(event: FormEvent<HTMLFormElement>): void {
    setCronError(null)
    const form = new FormData(event.currentTarget)
    if (text(form, "triggerKind") === "once" && text(form, "at").length === 0) {
      onTriggerChange(null)
      return
    }
    onTriggerChange(makeTrigger(form, schedule))
  }

  const trigger = schedule?.trigger
  const targetTemplate = schedule?.target.kind === "loop" ? schedule.target.template : undefined
  const targetDoneWhen = targetTemplate?.["doneWhen"]
  const donePredicate = Array.isArray(targetDoneWhen) && isRecord(targetDoneWhen[0]) ? targetDoneWhen[0] : undefined
  const checkCommand = donePredicate !== undefined && Array.isArray(donePredicate["command"]) && typeof donePredicate["command"][0] === "string"
    ? donePredicate["command"][0]
    : ""
  const targetSpec = schedule?.target.kind === "run"
    ? schedule.target.spec
    : targetTemplate !== undefined && isRecord(targetTemplate["spec"]) ? targetTemplate["spec"] : undefined
  const formClass = "grid max-w-3xl gap-6"
  return (
    <form className={formClass} onChange={changeDraft} onSubmit={(event) => void submit(event)}>
      <h2>{schedule === undefined ? "Create schedule" : `Edit ${schedule.name}`}</h2>
      <label className={labelClass}>Schedule name
        <input className={fieldClass} name="name" required defaultValue={schedule?.name ?? ""} />
      </label>
      <ScheduleTriggerFields trigger={trigger} cronError={fieldCronError} />
      <fieldset className="grid gap-4 border-0 p-0">
        <legend className="mb-3 text-base font-semibold text-heading">Target</legend>
        <label className={labelClass}>Target type
          <select className={fieldClass} name="targetKind" value={targetKind} onChange={(event) => setTargetKind(event.currentTarget.value === "loop" ? "loop" : "run")}>
            <option value="run">Run</option><option value="loop">Loop</option>
          </select>
        </label>
        <label className={labelClass}>Prompt
          <textarea className="min-h-28 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 py-2 text-base text-text" name="prompt" required defaultValue={typeof targetSpec?.prompt === "string" ? targetSpec.prompt : ""} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Model<input className={fieldClass} name="model" defaultValue={typeof targetSpec?.model === "string" ? targetSpec.model : ""} /></label>
          <label className={labelClass}>Reasoning
            <select className={fieldClass} name="reasoning" defaultValue={typeof targetSpec?.reasoning === "string" ? targetSpec.reasoning : ""}>
              <option value="">Project default</option>{["off", "minimal", "low", "medium", "high", "xhigh", "max"].map((level) => <option value={level} key={level}>{level}</option>)}
            </select>
          </label>
          <label className={labelClass}>Run timeout (milliseconds)<input className={fieldClass} name="timeoutMs" type="number" min="1" defaultValue={typeof targetSpec?.timeoutMs === "number" ? targetSpec.timeoutMs : ""} /></label>
        </div>
        {targetKind === "loop" && (
          <>
            <label className={labelClass}>Done predicate
              <select className={fieldClass} name="doneKind" defaultValue={donePredicate?.["kind"] === "goal" || donePredicate?.["kind"] === "check" ? donePredicate["kind"] : "marker"}><option value="marker">Completion marker</option><option value="goal">Goal state</option><option value="check">Check command</option></select>
            </label>
            <label className={labelClass}>Check command
              <input className={fieldClass} name="checkCommand" placeholder="test -f READY" defaultValue={checkCommand} />
            </label>
            <label className={labelClass}>Check timeout (milliseconds)<input className={fieldClass} name="checkTimeoutMs" type="number" min="1" defaultValue={typeof donePredicate?.["timeoutMs"] === "number" ? donePredicate["timeoutMs"] : ""} /></label>
            <p className="m-0 max-w-prose text-sm text-muted">Blank budget fields use account defaults, bounded by configured administrator limits.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={labelClass}>Maximum iterations<input className={fieldClass} name="maxIterations" type="number" min="1" defaultValue={schedule?.target.kind === "loop" ? String(schedule.target.template["maxIterations"] ?? "") : ""} /></label>
              <label className={labelClass}>Maximum wall time (milliseconds)<input className={fieldClass} name="maxWallMs" type="number" min="1" defaultValue={schedule?.target.kind === "loop" ? String(schedule.target.template["maxWallMs"] ?? "") : ""} /></label>
              <label className={labelClass}>Maximum consecutive failures<input className={fieldClass} name="maxConsecutiveFailures" type="number" min="1" defaultValue={schedule?.target.kind === "loop" ? String(schedule.target.template["maxConsecutiveFailures"] ?? "") : ""} /></label>
              <label className={labelClass}>Cadence (milliseconds)<input className={fieldClass} name="cadenceMs" type="number" min="0" defaultValue={schedule?.target.kind === "loop" ? String(schedule.target.template["cadenceMs"] ?? "") : ""} /></label>
              <label className={labelClass}>Carry-forward bytes<input className={fieldClass} name="carryForwardBytes" type="number" min="0" defaultValue={schedule?.target.kind === "loop" ? String(schedule.target.template["carryForwardBytes"] ?? "") : ""} /></label>
              <label className={labelClass}>Backoff initial delay (milliseconds)<input className={fieldClass} name="backoffInitialMs" type="number" min="0" defaultValue={schedule?.target.kind === "loop" && isRecord(schedule.target.template["backoff"]) ? String(schedule.target.template["backoff"]["initialMs"] ?? "") : ""} /></label>
              <label className={labelClass}>Backoff maximum delay (milliseconds)<input className={fieldClass} name="backoffMaxMs" type="number" min="0" defaultValue={schedule?.target.kind === "loop" && isRecord(schedule.target.template["backoff"]) ? String(schedule.target.template["backoff"]["maxMs"] ?? "") : ""} /></label>
              <label className={labelClass}>Backoff factor<input className={fieldClass} name="backoffFactor" type="number" min="1" step="any" defaultValue={schedule?.target.kind === "loop" && isRecord(schedule.target.template["backoff"]) ? String(schedule.target.template["backoff"]["factor"] ?? "") : ""} /></label>
              <label className={labelClass}>Session mode<select className={fieldClass} name="sessionMode" defaultValue={schedule?.target.kind === "loop" && schedule.target.template["sessionMode"] === "continue" ? "continue" : "fresh"}><option value="fresh">Fresh session</option><option value="continue">Continue session</option></select></label>
            </div>
          </>
        )}
      </fieldset>
      <fieldset className="grid gap-4 border-0 p-0">
        <legend className="mb-3 text-base font-semibold text-heading">Policies</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Overlap
            <select className={fieldClass} name="overlap" defaultValue={schedule?.overlap ?? ""}><option value="">Server default</option><option value="skip">Skip</option><option value="queue">Queue</option><option value="parallel">Parallel</option></select>
          </label>
          <label className={labelClass}>Queue maximum<input className={fieldClass} name="queueMax" type="number" min="1" defaultValue={schedule?.queueMax ?? ""} /></label>
          <label className={labelClass}>Misfire
            <select className={fieldClass} name="misfire" defaultValue={schedule?.misfire ?? ""}><option value="">Server default</option><option value="skip">Skip missed fires</option><option value="fire_once">Fire once</option><option value="fire_all">Fire all</option></select>
          </label>
          <label className={labelClass}>Misfire grace (milliseconds)<input className={fieldClass} name="misfireGraceMs" type="number" min="0" defaultValue={schedule?.misfireGraceMs ?? ""} /></label>
          <label className={labelClass}>Maximum catch-up fires<input className={fieldClass} name="maxCatchup" type="number" min="1" defaultValue="" /></label>
          <label className={labelClass}>End at (optional)<input className={fieldClass} name="endAt" type="datetime-local" defaultValue={dateInput(schedule?.endAt)} /></label>
          <label className={labelClass}>Maximum fires (optional)<input className={fieldClass} name="maxFires" type="number" min="1" defaultValue={schedule?.maxFires ?? ""} /></label>
        </div>
      </fieldset>
      {error !== null && <p className="m-0 max-w-prose text-sm text-error" role="alert">{error}</p>}
      <button className="min-h-11 min-w-48 whitespace-normal rounded-[var(--radius-control)] bg-accent px-5 font-semibold text-panel hover:brightness-95 disabled:cursor-not-allowed disabled:bg-surface disabled:text-text disabled:opacity-100" type="submit" disabled={saving}>
        {saving ? "Saving…" : schedule === undefined ? "Create schedule" : "Save schedule"}
      </button>
    </form>
  )
}
