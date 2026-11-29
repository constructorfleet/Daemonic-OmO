import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import { patchFromSettingsForm, SettingsNumberField } from "./settings-form"

const api = createApiClient()
const SETTINGS_QUERY_KEY = ["user-settings"] as const
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Settings could not be saved"
}

export function SettingsPage() {
  const queryClient = useQueryClient()
  const form = useRef<HTMLFormElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const settings = useQuery({ queryKey: SETTINGS_QUERY_KEY, queryFn: () => api.getUserSettings() })

  useEffect(() => {
    if (settings.data !== undefined) form.current?.reset()
  }, [settings.data])

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (settings.data === undefined) return
    setSaving(true)
    setSaved(false)
    setError(null)
    try {
      const patch = patchFromSettingsForm(new FormData(event.currentTarget), settings.data)
      if (Object.keys(patch).length === 0) {
        setSaved(true)
        return
      }
      const updated = await api.updateUserSettings(patch)
      queryClient.setQueryData(SETTINGS_QUERY_KEY, updated)
      setSaved(true)
    } catch (cause) {
      if (!(cause instanceof ApiError) && !(cause instanceof Error)) throw cause
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="grid min-w-0 gap-6" aria-label="User settings" data-testid="settings-page">
      <p className="max-w-prose text-sm text-muted">
        These defaults apply to your runs, loops, schedules, and session reads. Administrators set the maximum values.
      </p>
      {settings.isPending && <p role="status">Loading settings…</p>}
      {settings.error !== null && <p className="text-sm text-error" role="alert">{errorMessage(settings.error)}</p>}
      {settings.data !== undefined && (
        <form ref={form} className="grid max-w-3xl gap-6" onSubmit={(event) => void save(event)}>
          <section className="grid min-w-0 gap-4" aria-labelledby="settings-run-heading">
            <h2 id="settings-run-heading" className="text-lg font-semibold text-heading">Runs and session reads</h2>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <SettingsNumberField label="Maximum running tasks" name="maxRunning" value={settings.data.maxRunning} />
              <SettingsNumberField label="Maximum tasks per project" name="maxRunningPerProject" value={settings.data.maxRunningPerProject} />
              <SettingsNumberField label="Run timeout in milliseconds" name="runTimeoutMs" value={settings.data.runTimeoutMs} />
              <SettingsNumberField label="Session read budget in bytes" name="readBytes" value={settings.data.readBytes} />
            </div>
            <label className="grid min-w-0 gap-2 text-sm text-heading">
              Default model
              <input
                className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                data-testid="settings-defaultModel"
                name="defaultModel"
                defaultValue={settings.data.defaultModel ?? ""}
              />
            </label>
            <label className="grid min-w-0 gap-2 text-sm text-heading">
              Default reasoning
              <select
                className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                data-testid="settings-defaultReasoning"
                name="defaultReasoning"
                defaultValue={settings.data.defaultReasoning ?? ""}
              >
                <option value="">Use provider default</option>
                {["off", "minimal", "low", "medium", "high", "xhigh", "max"].map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
            </label>
          </section>
          <section className="grid min-w-0 gap-4 border-t border-hairline pt-5" aria-labelledby="settings-loop-heading">
            <h2 id="settings-loop-heading" className="text-lg font-semibold text-heading">Loop defaults</h2>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <SettingsNumberField label="Maximum iterations" name="loopMaxIterations" value={settings.data.loopMaxIterations} />
              <SettingsNumberField label="Maximum wall time in milliseconds" name="loopMaxWallMs" value={settings.data.loopMaxWallMs} />
              <SettingsNumberField label="Maximum consecutive failures" name="loopMaxConsecutiveFailures" value={settings.data.loopMaxConsecutiveFailures} />
              <SettingsNumberField label="Check timeout in milliseconds" name="loopCheckTimeoutMs" value={settings.data.loopCheckTimeoutMs} />
              <SettingsNumberField label="Cadence in milliseconds" name="loopCadenceMs" value={settings.data.loopCadenceMs} min={0} />
              <SettingsNumberField label="Initial backoff in milliseconds" name="loopBackoffInitialMs" value={settings.data.loopBackoffInitialMs} />
              <SettingsNumberField label="Backoff factor" name="loopBackoffFactor" value={settings.data.loopBackoffFactor} step="any" />
              <SettingsNumberField label="Maximum backoff in milliseconds" name="loopBackoffMaxMs" value={settings.data.loopBackoffMaxMs} />
              <SettingsNumberField label="Carry-forward bytes" name="loopCarryForwardBytes" value={settings.data.loopCarryForwardBytes} min={0} />
            </div>
          </section>
          <section className="grid min-w-0 gap-4 border-t border-hairline pt-5" aria-labelledby="settings-schedule-heading">
            <h2 id="settings-schedule-heading" className="text-lg font-semibold text-heading">Schedules</h2>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <label className="grid min-w-0 gap-2 text-sm text-heading">
                Default overlap
                <select className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" name="defaultOverlap" defaultValue={settings.data.defaultOverlap}>
                  <option value="skip">Skip</option>
                  <option value="queue">Queue</option>
                  <option value="parallel">Parallel</option>
                </select>
              </label>
              <label className="grid min-w-0 gap-2 text-sm text-heading">
                Default misfire
                <select className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" name="defaultMisfire" defaultValue={settings.data.defaultMisfire}>
                  <option value="skip">Skip</option>
                  <option value="fire_once">Fire once</option>
                  <option value="fire_all">Fire all</option>
                </select>
              </label>
              <label className="grid min-w-0 gap-2 text-sm text-heading">
                Timezone
                <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" name="timezone" required defaultValue={settings.data.timezone} />
              </label>
            </div>
          </section>
          {error !== null && <p className="text-sm text-error" role="alert">{error}</p>}
          {saved && <p className="text-sm text-success" role="status">Settings saved</p>}
          <button
            className="min-h-11 w-fit rounded-[var(--radius-control)] bg-accent px-5 font-semibold text-panel disabled:cursor-not-allowed disabled:opacity-60"
            type="submit"
            disabled={saving}
            data-testid="settings-save"
          >
            {saving ? "Saving…" : "Save settings"}
          </button>
        </form>
      )}
    </section>
  )
}
