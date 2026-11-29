import { useRef, useState } from "react"
import type { FormEvent, KeyboardEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { Project } from "./api-model"
import { useModalScrollLock } from "./modal-scroll-lock"

type RunLauncherApi = Pick<ReturnType<typeof createApiClient>, "createRun">

type RunLauncherProps = {
  readonly project: Project
  readonly api?: RunLauncherApi
  readonly held?: boolean
}

const defaultApi = createApiClient()
const REASONING = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "The run could not be started"
}

export function RunLauncher({ project, api = defaultApi, held = false }: RunLauncherProps) {
  const queryClient = useQueryClient()
  const killSwitch = useQuery({ queryKey: ["kill-switch"], queryFn: () => defaultApi.killSwitchState() })
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [worktree, setWorktree] = useState(project.settings.worktreeForAdhoc)
  useModalScrollLock(open)
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const spawnHeld = held || (killSwitch.data?.held ?? false)

  function close(): void {
    setOpen(false)
    trigger.current?.focus()
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault()
      close()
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

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const prompt = form.get("prompt")
    const model = form.get("model")
    const reasoning = form.get("reasoning")
    const level = REASONING.find((candidate) => candidate === reasoning)
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      setError("Enter a prompt before starting the agent")
      return
    }
    setBusy(true)
    setError(null)
    try {
      const run = await api.createRun(project.id, {
        prompt: prompt.trim(),
        ...(typeof model === "string" && model.trim().length > 0 ? { model: model.trim() } : {}),
        ...(level === undefined ? {} : { reasoning: level }),
        worktree,
      })
      queryClient.setQueryData(["run", run.id], run)
      queryClient.setQueryData<readonly typeof run[]>(["runs"], (current) =>
        current === undefined ? [run] : [run, ...current.filter((item) => item.id !== run.id)])
      setCreatedId(run.id)
    } catch (cause) {
      if (!(cause instanceof Error)) throw cause
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        ref={trigger}
        className="min-h-11 min-w-0 max-w-full [overflow-wrap:anywhere] rounded-[var(--radius-control)] bg-accent px-4 py-2 font-semibold text-panel disabled:cursor-not-allowed disabled:opacity-60"
        type="button"
        title={spawnHeld ? "Release the spawn hold before starting an agent" : undefined}
        disabled={spawnHeld}
        onClick={() => {
          setCreatedId(null)
          setError(null)
          setWorktree(project.settings.worktreeForAdhoc)
          setOpen(true)
        }}
      >
        New agent
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-panel/80 p-4"
          role="presentation"
          onKeyDown={keyDown}
        >
          <div
            ref={dialog}
            className="max-h-full w-full max-w-2xl overflow-auto rounded-[var(--radius-surface)] border border-control-edge bg-surface p-5 text-text"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-agent-title"
            tabIndex={-1}
          >
            <h2 id="new-agent-title" className="text-[length:var(--font-size-title)] font-semibold text-heading">
              New agent in {project.name}
            </h2>
            {createdId === null ? (
              <form className="mt-5 grid gap-4" onSubmit={(event) => void submit(event)}>
                <label className="grid gap-2 text-sm text-heading">
                  Prompt
                  <textarea
                    className="min-h-32 rounded-[var(--radius-control)] border border-control-edge bg-panel p-3 text-base text-text"
                    name="prompt"
                    required
                    autoFocus
                  />
                </label>
                <label className="grid gap-2 text-sm text-heading">
                  Model
                  <input
                    className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
                    name="model"
                    defaultValue={project.settings.defaultModel ?? ""}
                  />
                </label>
                <label className="grid gap-2 text-sm text-heading">
                  Reasoning
                  <select
                    className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
                    name="reasoning"
                    defaultValue={project.settings.defaultReasoning ?? ""}
                  >
                    <option value="">Use project default</option>
                    {REASONING.map((level) => <option key={level} value={level}>{level}</option>)}
                  </select>
                </label>
                <p className="m-0 text-sm text-text">
                  Permission mode: <output>agent-dir default</output>
                </p>
                <label className="flex min-h-11 items-center gap-3 text-base text-heading">
                  <input type="checkbox" checked={worktree} onChange={(event) => setWorktree(event.currentTarget.checked)} />
                  Use a worktree
                </label>
                {error !== null && <p role="alert" className="m-0 text-sm text-error">{error}</p>}
                <div className="flex flex-wrap gap-3">
                  <button
                    className="min-h-11 rounded-[var(--radius-control)] bg-accent px-4 font-semibold text-panel disabled:cursor-not-allowed disabled:opacity-60"
                    type="submit"
                    disabled={busy || spawnHeld}
                  >
                    {busy ? "Starting…" : "Start agent"}
                  </button>
                  <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading" type="button" onClick={close}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-5 grid gap-4">
                <p role="status" className="m-0 text-success">Run queued by the server.</p>
                <a className="min-h-11 w-fit text-accent underline" href={`/runs?run=${encodeURIComponent(createdId)}`}>
                  View run
                </a>
                <button className="min-h-11 w-fit rounded-[var(--radius-control)] border border-control-edge px-4 text-heading" type="button" onClick={close}>
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
