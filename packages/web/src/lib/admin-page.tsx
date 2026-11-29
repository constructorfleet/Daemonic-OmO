import { useEffect, useRef, useState } from "react"
import type { FormEvent, KeyboardEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { AdminUser, AdminUserPatch } from "./api"
import { AdminCompatibilityPanel, parseCompat } from "./admin-compatibility-panel"
import { AdminUsersPanel } from "./admin-users-panel"

const api = createApiClient()
const USERS_QUERY_KEY = ["admin-users"] as const
const COMPAT_QUERY_KEY = ["admin-compat"] as const

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed"
}

function providerInstruction(agentDir: string): string {
  return `OMO_CODING_AGENT_DIR="${agentDir}" omo auth login`
}

export function AdminPage() {
  const queryClient = useQueryClient()
  const [issuer, setIssuer] = useState("")
  const [sub, setSub] = useState("")
  const [email, setEmail] = useState("")
  const [agentDir, setAgentDir] = useState("")
  const [pendingDirChange, setPendingDirChange] = useState<{ user: AdminUser; patch: AdminUserPatch } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionStatus, setActionStatus] = useState<string | null>(null)
  const dialog = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const users = useQuery({ queryKey: USERS_QUERY_KEY, queryFn: () => api.listAdminUsers() })
  const compatibility = useQuery({
    queryKey: COMPAT_QUERY_KEY,
    queryFn: async () => parseCompat(await api.adminCompatibility()),
  })

  async function refreshUsers(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY })
  }

  async function updateUser(user: AdminUser, patch: AdminUserPatch): Promise<boolean> {
    if (patch.agentDir !== undefined && patch.agentDir !== user.agentDir) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setPendingDirChange({ user, patch })
      return false
    }
    await api.updateAdminUser(user.id, patch)
    await refreshUsers()
    return true
  }

  async function confirmAgentDirChange(): Promise<void> {
    const pending = pendingDirChange
    if (pending === null) return
    try {
      await api.updateAdminUser(pending.user.id, pending.patch)
      setPendingDirChange(null)
      await refreshUsers()
    } catch (cause) {
      if (!(cause instanceof ApiError) && !(cause instanceof Error)) throw cause
      setActionError(errorMessage(cause))
      setPendingDirChange(null)
    }
  }

  function dialogKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault()
      setPendingDirChange(null)
      return
    }
    if (event.key !== "Tab") return
    const buttons = dialog.current?.querySelectorAll("button")
    if (buttons === undefined || buttons.length === 0) return
    const first = buttons.item(0)
    const last = buttons.item(buttons.length - 1)
    if (first === null || last === null) return
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  useEffect(() => {
    if (pendingDirChange !== null) {
      dialog.current?.querySelector("button")?.focus()
    } else {
      returnFocus.current?.focus()
      returnFocus.current = null
    }
  }, [pendingDirChange])

  async function provision(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setActionError(null)
    setActionStatus(null)
    try {
      await api.createAdminUser({
        issuer,
        sub,
        ...(email.trim().length === 0 ? {} : { email }),
        ...(agentDir.trim().length === 0 ? {} : { agentDir }),
      })
      await refreshUsers()
      setIssuer("")
      setSub("")
      setEmail("")
      setAgentDir("")
      setActionStatus("User provisioned. Provider login must be completed on this machine.")
    } catch (cause) {
      if (!(cause instanceof ApiError) && !(cause instanceof Error)) throw cause
      setActionError(errorMessage(cause))
    }
  }

  const commandDir = pendingDirChange?.patch.agentDir ?? ""

  return (
    <section className="grid min-w-0 gap-7" aria-label="Admin console" data-testid="admin-page">
      <AdminUsersPanel
        users={users.data}
        loading={users.isPending}
        error={users.error}
        onSave={updateUser}
      />

      <section className="grid min-w-0 gap-4 border-t border-hairline pt-5" aria-labelledby="admin-provision-heading">
        <h2 id="admin-provision-heading" className="text-lg font-semibold text-heading">Provision a user</h2>
        <form className="grid max-w-2xl gap-4" onSubmit={(event) => void provision(event)} data-testid="admin-provision-form">
          <label className="grid min-w-0 gap-2 text-sm text-heading">
            Identity provider issuer
            <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" required type="url" value={issuer} onChange={(event) => setIssuer(event.currentTarget.value)} data-testid="admin-issuer" />
          </label>
          <label className="grid min-w-0 gap-2 text-sm text-heading">
            Subject
            <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" required value={sub} onChange={(event) => setSub(event.currentTarget.value)} data-testid="admin-sub" />
          </label>
          <label className="grid min-w-0 gap-2 text-sm text-heading">
            Email
            <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" type="email" value={email} onChange={(event) => setEmail(event.currentTarget.value)} data-testid="admin-email" />
          </label>
          <label className="grid min-w-0 gap-2 text-sm text-heading">
            Agent directory
            <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={agentDir} onChange={(event) => setAgentDir(event.currentTarget.value)} data-testid="admin-new-agent-dir" />
          </label>
          {actionError !== null && <p className="text-sm text-error" role="alert">{actionError}</p>}
          {actionStatus !== null && <p className="text-sm text-success" role="status">{actionStatus}</p>}
          <button className="min-h-11 w-fit rounded-[var(--radius-control)] bg-accent px-5 font-semibold text-panel" type="submit" data-testid="admin-provision">
            Provision user
          </button>
        </form>
      </section>

      <AdminCompatibilityPanel
        rows={compatibility.data}
        loading={compatibility.isPending}
        error={compatibility.error}
      />

      {pendingDirChange !== null && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-panel/80 p-4" role="presentation">
          <section
            ref={dialog}
            className="grid w-full max-w-xl gap-4 rounded-[var(--radius-surface)] border border-control-edge bg-surface p-5 text-text"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="admin-agent-dir-title"
            data-testid="admin-agent-dir-dialog"
            onKeyDown={dialogKeyDown}
          >
            <h2 id="admin-agent-dir-title" className="text-lg font-semibold text-heading">Change agent directory</h2>
            <p className="break-all text-sm text-text">{commandDir}</p>
            <p className="text-sm text-muted">Provider logins stay on this machine. Run this command after confirming the directory change:</p>
            <code className="break-all rounded-[var(--radius-control)] bg-panel p-3 text-sm text-text" data-testid="admin-provider-login-command">
              {providerInstruction(commandDir)}
            </code>
            <div className="flex flex-wrap gap-3">
              <button className="min-h-11 rounded-[var(--radius-control)] bg-accent px-4 font-semibold text-panel" type="button" onClick={() => void confirmAgentDirChange()} data-testid="admin-agent-dir-confirm">
                Confirm directory change
              </button>
              <button className="min-h-11 rounded-[var(--radius-control)] border border-control-edge px-4 text-heading" type="button" onClick={() => setPendingDirChange(null)}>
                Cancel
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
