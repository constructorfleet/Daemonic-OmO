import { useState, type FormEvent } from "react"
import type { AutomationApi } from "../../lib/automation-api"
import { errorMessage } from "../../lib/automation-model"
import type { Loop } from "../../lib/automation-model"

type LoopFormProps = {
  readonly projectId: string
  readonly api: AutomationApi
  readonly onCreated: (loop: Loop) => void
}

const inputClass = "min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
const labelClass = "grid gap-2 text-sm text-heading"

function numberField(form: FormData, key: string): number | undefined {
  const value = form.get(key)
  return typeof value === "string" && value.trim().length > 0 ? Number(value) : undefined
}

function stringField(form: FormData, key: string): string {
  const value = form.get(key)
  return typeof value === "string" ? value.trim() : ""
}

function loopInput(form: FormData): Readonly<Record<string, unknown>> {
  const command = stringField(form, "checkCommand")
  const kind = stringField(form, "doneKind")
  const checkTimeoutMs = numberField(form, "checkTimeoutMs")
  const predicate = {
    kind,
    ...(kind === "check" ? { command: [command] } : {}),
    ...(kind === "check" && checkTimeoutMs !== undefined ? { timeoutMs: checkTimeoutMs } : {}),
  }
  const model = stringField(form, "model")
  const reasoning = stringField(form, "reasoning")
  return {
    prompt: stringField(form, "prompt"),
    ...(model.length === 0 ? {} : { model }),
    ...(reasoning.length === 0 ? {} : { reasoning }),
    ...(numberField(form, "timeoutMs") === undefined ? {} : { timeoutMs: numberField(form, "timeoutMs") }),
    doneWhen: [predicate],
    ...(numberField(form, "maxIterations") === undefined ? {} : { maxIterations: numberField(form, "maxIterations") }),
    ...(numberField(form, "maxWallMs") === undefined ? {} : { maxWallMs: numberField(form, "maxWallMs") }),
    ...(numberField(form, "maxConsecutiveFailures") === undefined ? {} : { maxConsecutiveFailures: numberField(form, "maxConsecutiveFailures") }),
    ...(numberField(form, "cadenceMs") === undefined ? {} : { cadenceMs: numberField(form, "cadenceMs") }),
    ...(numberField(form, "carryForwardBytes") === undefined ? {} : { carryForwardBytes: numberField(form, "carryForwardBytes") }),
    ...(numberField(form, "backoffInitialMs") === undefined && numberField(form, "backoffMaxMs") === undefined && stringField(form, "backoffFactor").length === 0
      ? {}
      : {
          backoff: {
            ...(numberField(form, "backoffInitialMs") === undefined ? {} : { initialMs: numberField(form, "backoffInitialMs") }),
            ...(numberField(form, "backoffMaxMs") === undefined ? {} : { maxMs: numberField(form, "backoffMaxMs") }),
            ...(stringField(form, "backoffFactor").length === 0 ? {} : { factor: Number(stringField(form, "backoffFactor")) }),
          },
        }),
    sessionMode: stringField(form, "sessionMode"),
  }
}

export function LoopForm({ projectId, api, onCreated }: LoopFormProps) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const loop = await api.createLoop(projectId, loopInput(new FormData(event.currentTarget)))
      onCreated(loop)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="grid max-w-3xl gap-6" onSubmit={(event) => void submit(event)}>
      <h2>Create loop</h2>
      <label className={labelClass}>Prompt
        <textarea className="min-h-28 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 py-2 text-base text-text" name="prompt" required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>Model<input className={inputClass} name="model" /></label>
        <label className={labelClass}>Reasoning
          <select className={inputClass} name="reasoning" defaultValue="">
            <option value="">Project default</option>{["off", "minimal", "low", "medium", "high", "xhigh", "max"].map((level) => <option value={level} key={level}>{level}</option>)}
          </select>
        </label>
        <label className={labelClass}>Run timeout (milliseconds)<input className={inputClass} name="timeoutMs" type="number" min="1" /></label>
        <label className={labelClass}>Done predicate
          <select className={inputClass} name="doneKind" defaultValue="marker"><option value="marker">Completion marker</option><option value="goal">Goal state</option><option value="check">Check command</option></select>
        </label>
        <label className={labelClass}>Check command<input className={inputClass} name="checkCommand" placeholder="test -f READY" /></label>
        <label className={labelClass}>Check timeout (milliseconds)<input className={inputClass} name="checkTimeoutMs" type="number" min="1" /></label>
      </div>
      <p className="m-0 max-w-prose text-sm text-muted">Blank budget fields use account settings and configured hard caps.</p>
      <fieldset className="grid gap-4 border-0 p-0">
        <legend className="mb-3 text-base font-semibold text-heading">Budgets and pacing</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>Maximum iterations<input className={inputClass} name="maxIterations" type="number" min="1" /></label>
          <label className={labelClass}>Maximum wall time (milliseconds)<input className={inputClass} name="maxWallMs" type="number" min="1" /></label>
          <label className={labelClass}>Maximum consecutive failures<input className={inputClass} name="maxConsecutiveFailures" type="number" min="1" /></label>
          <label className={labelClass}>Cadence (milliseconds)<input className={inputClass} name="cadenceMs" type="number" min="0" /></label>
          <label className={labelClass}>Backoff initial delay (milliseconds)<input className={inputClass} name="backoffInitialMs" type="number" min="0" /></label>
          <label className={labelClass}>Backoff maximum delay (milliseconds)<input className={inputClass} name="backoffMaxMs" type="number" min="0" /></label>
          <label className={labelClass}>Backoff factor<input className={inputClass} name="backoffFactor" type="number" min="1" step="any" /></label>
          <label className={labelClass}>Carry-forward bytes<input className={inputClass} name="carryForwardBytes" type="number" min="0" /></label>
          <label className={labelClass}>Session mode<select className={inputClass} name="sessionMode"><option value="fresh">Fresh session</option><option value="continue">Continue session</option></select></label>
        </div>
      </fieldset>
      {error !== null && <p className="m-0 max-w-prose text-sm text-error" role="alert">{error}</p>}
      <button className="min-h-11 min-w-48 whitespace-normal rounded-[var(--radius-control)] bg-accent px-5 font-semibold text-panel hover:brightness-95 disabled:cursor-not-allowed disabled:bg-surface disabled:text-text disabled:opacity-100" type="submit" disabled={saving}>
        {saving ? "Creating…" : "Create loop"}
      </button>
    </form>
  )
}
