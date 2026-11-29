import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import type { FormEvent, KeyboardEvent } from "react"
import { ApiError, createApiClient } from "./api"
import type { ThreadRecord } from "./run-model"
import { useModalScrollLock } from "./modal-scroll-lock"

type ThreadControlsApi = Pick<ReturnType<typeof createApiClient>,
  "listThreads" | "sendThread" | "interruptThread" | "closeThread" | "setThreadModel">
type ThreadControlsProps = {
  readonly thread: string
  readonly projectId?: string
  readonly threadInfo?: ThreadRecord
  readonly api?: ThreadControlsApi
  readonly onStatusChange?: (message: string | null) => void
}

const defaultApi = createApiClient()
const SEND_MODES = ["auto", "steer", "follow_up"] as const

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "The thread action could not be completed"
}

function DisabledControl({ name, reason }: { readonly name: string; readonly reason: string }) {
  return (
    <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-muted disabled:cursor-not-allowed" type="button" disabled title={reason} aria-label={`${name}: ${reason}`}>
      {name}
    </button>
  )
}

export function ThreadControls({ thread, projectId, threadInfo, api = defaultApi, onStatusChange }: ThreadControlsProps) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<(typeof SEND_MODES)[number]>("auto")
  const [closeConfirm, setCloseConfirm] = useState(false)
  const [closeWaitMs, setCloseWaitMs] = useState(30_000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  useModalScrollLock(closeConfirm)
  const closeTrigger = useRef<HTMLButtonElement>(null)
  const closeCancel = useRef<HTMLButtonElement>(null)
  const closeDialog = useRef<HTMLElement>(null)
  const closeDialogWasOpen = useRef(false)
  const threadQuery = useQuery({
    queryKey: ["thread-controls", projectId ?? null, thread],
    queryFn: async () => (await api.listThreads(projectId)).find((item) => item.thread === thread) ?? null,
    enabled: threadInfo === undefined,
  })
  const snapshot = threadInfo ?? threadQuery.data
  const queryPending = threadInfo === undefined && threadQuery.isPending
  const queryError = threadInfo === undefined ? threadQuery.error : null
  const controls = snapshot?.controls ?? []
  const can = (name: string): boolean => controls.includes(name)

  useEffect(() => {
    if (closeConfirm) {
      closeDialogWasOpen.current = true
      closeCancel.current?.focus()
    } else if (closeDialogWasOpen.current) {
      closeDialogWasOpen.current = false
      closeTrigger.current?.focus()
    }
  }, [closeConfirm])

  function closeDialogKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === "Escape") {
      event.preventDefault()
      setCloseConfirm(false)
      return
    }
    if (event.key !== "Tab") return
    const focusable = closeDialog.current?.querySelectorAll<HTMLElement>(
      "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
    )
    if (focusable === undefined || focusable.length === 0) return
    const first = focusable.item(0)
    const last = focusable.item(focusable.length - 1)
    if (first === null || last === null) return
    if (event.shiftKey && (document.activeElement === first || document.activeElement === closeDialog.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function action(name: "interrupt" | "close" | "model", model?: string, waitMs = 0): Promise<void> {
    setBusy(true)
    setError(null)
    setStatus(null)
    onStatusChange?.(null)
    try {
      let message: string
      if (name === "interrupt") {
        await api.interruptThread(thread, projectId)
        message = "Thread interrupted."
      } else if (name === "close") {
        const result = await api.closeThread(thread, waitMs, projectId)
        message = result.closed ? "Thread closed." : `Thread could not close: ${result.reason}.`
      } else if (model !== undefined) {
        await api.setThreadModel(thread, model, projectId)
        message = "Model updated."
      } else {
        throw new TypeError("A model is required to update the thread")
      }
      await queryClient.invalidateQueries({ queryKey: ["thread-controls", projectId ?? null, thread] })
      setCloseConfirm(false)
      setStatus(message)
      onStatusChange?.(message)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const text = form.get("message")
    if (typeof text !== "string" || text.trim().length === 0) return
    setBusy(true)
    setError(null)
    setStatus(null)
    onStatusChange?.(null)
    try {
      const result = await api.sendThread(thread, { text: text.trim(), mode }, projectId)
      await queryClient.invalidateQueries({ queryKey: ["thread-controls", projectId ?? null, thread] })
      const message = `Message accepted: ${JSON.stringify(result)}`
      setStatus(message)
      onStatusChange?.(message)
      formElement.reset()
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid min-w-0 gap-5 border-t border-hairline pt-5" aria-labelledby="thread-controls-title" data-testid="thread-controls">
      <div className="grid gap-2">
        <h2 id="thread-controls-title" className="m-0 text-[length:var(--font-size-lead)] font-semibold text-heading">Thread controls</h2>
        <p className="m-0 break-all text-sm text-muted">{thread}</p>
      </div>
      {queryPending && <p className="m-0 text-sm text-muted" role="status">Loading thread controls…</p>}
      {queryError !== null && <p className="m-0 text-sm text-error" role="alert">{errorText(queryError)}</p>}
      {snapshot === null && !queryPending && <p className="m-0 text-sm text-muted">Thread is not available to this account.</p>}
      {snapshot !== null && snapshot !== undefined && (
        <>
          <form className="grid max-w-2xl gap-3" onSubmit={(event) => void send(event)}>
            <label className="grid gap-2 text-sm text-heading">
              Message
              <textarea className="min-h-28 rounded-[var(--radius-control)] border border-control-edge bg-panel p-3 text-base text-text" name="message" required />
            </label>
            <label className="grid gap-2 text-sm text-heading">
              Delivery mode
              <select className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={mode} onChange={(event) => setMode(SEND_MODES.find((candidate) => candidate === event.currentTarget.value) ?? "auto")}>
                {SEND_MODES.map((value) => <option value={value} key={value}>{value}</option>)}
              </select>
            </label>
            {can("send")
              ? <button className="min-h-11 w-fit rounded-[var(--radius-control)] bg-accent px-4 font-semibold text-panel disabled:opacity-60" type="submit" disabled={busy}>Send message</button>
              : <DisabledControl name="Send message" reason="This thread does not support send" />}
          </form>
          <form className="grid max-w-2xl gap-3" onSubmit={(event) => {
            event.preventDefault()
            const model = new FormData(event.currentTarget).get("model")
            if (typeof model === "string" && model.trim().length > 0) void action("model", model.trim())
          }}>
            <label className="grid gap-2 text-sm text-heading">
              Model
              <input className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" name="model" defaultValue="" />
            </label>
            {can("set_model")
              ? <button className="min-h-11 w-fit rounded-[var(--radius-control)] border border-control-edge px-4 text-heading disabled:opacity-60" type="submit" disabled={busy}>Set model</button>
              : <DisabledControl name="Set model" reason="This thread does not support set model" />}
          </form>
          <div className="flex flex-wrap gap-3">
            {can("interrupt")
              ? <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading disabled:opacity-60" type="button" disabled={busy} onClick={() => void action("interrupt")}>Interrupt</button>
              : <DisabledControl name="Interrupt" reason="This thread does not support interrupt" />}
            <button ref={closeTrigger} className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading disabled:opacity-60" type="button" disabled={busy} onClick={() => setCloseConfirm(true)}>Close thread</button>
          </div>
          {error !== null && <p className="m-0 text-sm text-error" role="alert">{error}</p>}
          {status !== null && <p className="m-0 text-sm text-success" role="status">{status}</p>}
          {closeConfirm && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-panel/80 p-4" role="presentation">
              <section
                ref={closeDialog}
                className="grid w-full max-w-lg gap-4 rounded-[var(--radius-surface)] border border-control-edge bg-surface p-5"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="close-thread-title"
                onKeyDown={closeDialogKeyDown}
              >
                <h3 id="close-thread-title" className="m-0 text-lg font-semibold text-heading">Close this thread?</h3>
                <p className="m-0 text-sm text-text">The thread will be closed through the daemon control API.</p>
                <label className="grid gap-2 text-sm text-heading">
                  Wait for shutdown (ms)
                  <input
                    className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
                    type="number"
                    min={0}
                    step={1}
                    value={closeWaitMs}
                    disabled={busy}
                    onChange={(event) => setCloseWaitMs(Number(event.currentTarget.value))}
                  />
                </label>
                <div className="flex flex-wrap gap-3">
                  <button
                    className="min-h-11 rounded-[var(--radius-control)] bg-error px-4 font-semibold text-panel disabled:opacity-60"
                    type="button"
                    disabled={busy || !Number.isSafeInteger(closeWaitMs) || closeWaitMs < 0}
                    onClick={() => void action("close", undefined, closeWaitMs)}
                  >
                    Confirm close
                  </button>
                  <button ref={closeCancel} className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading" type="button" disabled={busy} onClick={() => setCloseConfirm(false)}>Cancel</button>
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </section>
  )
}
