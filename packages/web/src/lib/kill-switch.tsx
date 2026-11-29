import { useEffect, useRef, useState } from "react"
import type { KeyboardEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { RunRecord } from "./run-model"
import { useModalScrollLock } from "./modal-scroll-lock"

type KillSwitchApi = Pick<ReturnType<typeof createApiClient>,
  "killSwitchState" | "engageKillSwitch" | "releaseKillSwitch">

type KillSwitchProps = { readonly api?: KillSwitchApi }
const defaultApi = createApiClient()

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "The kill switch action could not be completed"
}

function AffectedRuns({ runs }: { readonly runs: readonly RunRecord[] }) {
  if (runs.length === 0) return <p className="m-0 text-sm text-muted">No unfinished runs will be cancelled.</p>
  return (
    <ul className="m-0 grid max-h-56 list-none gap-2 overflow-auto p-0">
      {runs.map((run) => <li className="break-all text-sm text-text" key={run.id}>{run.id} · {run.state}</li>)}
    </ul>
  )
}

export function KillSwitch({ api = defaultApi }: KillSwitchProps) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useModalScrollLock(confirming)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLElement>(null)
  const dialogWasOpen = useRef(false)
  const state = useQuery({ queryKey: ["kill-switch"], queryFn: () => api.killSwitchState() })

  useEffect(() => {
    if (confirming) {
      dialogWasOpen.current = true
      cancelButton.current?.focus()
    } else if (dialogWasOpen.current) {
      dialogWasOpen.current = false
      trigger.current?.focus()
    }
  }, [confirming])

  function dialogKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape") {
      event.preventDefault()
      setConfirming(false)
      return
    }
    if (event.key !== "Tab") return
    const focusable = dialog.current?.querySelectorAll<HTMLElement>(
      "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
    )
    if (focusable === undefined || focusable.length === 0) return
    const first = focusable.item(0)
    const last = focusable.item(focusable.length - 1)
    if (first === null || last === null) return
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function engage(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await api.engageKillSwitch()
      await queryClient.invalidateQueries({ queryKey: ["kill-switch"] })
      await queryClient.invalidateQueries({ queryKey: ["runs"] })
      setConfirming(false)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  async function release(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await api.releaseKillSwitch()
      await queryClient.invalidateQueries({ queryKey: ["kill-switch"] })
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {state.data?.held && (
        <div className="grid min-w-0 gap-2 border-b border-hairline px-4 py-3 sm:flex sm:items-center sm:justify-between" role="status" data-testid="spawn-hold-banner">
          <span className="text-sm text-error">Spawn hold is active. New agent launches are blocked.</span>
          <button
            className="min-h-11 w-fit rounded-[var(--radius-control)] border border-control-edge px-4 text-heading disabled:opacity-60"
            type="button"
            data-testid="kill-switch-release"
            disabled={busy}
            onClick={() => void release()}
          >
            Release
          </button>
        </div>
      )}
      {!state.data?.held && (
        <button
          ref={trigger}
          className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-3 text-heading hover:bg-selection disabled:opacity-60"
          type="button"
          title={state.error === null ? "Stop this account's active runs and hold new spawns" : errorText(state.error)}
          disabled={state.isPending || state.error !== null}
          onClick={() => {
            setError(null)
            setConfirming(true)
          }}
        >
          Kill switch
        </button>
      )}
      {state.error !== null && <span className="sr-only" role="status">{errorText(state.error)}</span>}
      {error !== null && <p className="m-0 text-sm text-error" role="alert">{error}</p>}
      {confirming && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-panel/80 p-4" role="presentation">
          <section
            ref={dialog}
            className="grid max-h-full w-full max-w-xl gap-4 overflow-auto rounded-[var(--radius-surface)] border border-control-edge bg-surface p-5"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="kill-switch-title"
            onKeyDown={dialogKeyDown}
          >
            <h2 id="kill-switch-title" className="m-0 text-[length:var(--font-size-title)] font-semibold text-heading">Stop your runs?</h2>
            <p className="m-0 text-sm text-text">This cancels the unfinished runs below and blocks new launches until you release the hold.</p>
            {state.isPending ? <p className="m-0 text-sm text-muted" role="status">Loading unfinished runs…</p> : <AffectedRuns runs={state.data?.runs ?? []} />}
            {error !== null && <p className="m-0 text-sm text-error" role="alert">{error}</p>}
            <div className="flex flex-wrap gap-3">
              <button className="min-h-11 rounded-[var(--radius-control)] bg-error px-4 font-semibold text-panel disabled:opacity-60" type="button" disabled={busy || state.isPending || state.error !== null} onClick={() => void engage()}>
                {busy ? "Stopping…" : "Stop runs"}
              </button>
              <button ref={cancelButton} className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading" type="button" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
