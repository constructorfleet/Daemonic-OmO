import { useEffect, useState } from "react"
import type { FormEvent } from "react"
import { ApiError } from "./api"
import type { AdminUser, AdminUserPatch } from "./api"

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed"
}

export function AdminUserEditor({
  user,
  onSave,
}: {
  readonly user: AdminUser
  readonly onSave: (user: AdminUser, patch: AdminUserPatch) => Promise<boolean>
}) {
  const [role, setRole] = useState(user.role)
  const [agentDir, setAgentDir] = useState(user.agentDir)
  const [roots, setRoots] = useState(user.allowedRoots.join("\n"))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setRole(user.role)
    setAgentDir(user.agentDir)
    setRoots(user.allowedRoots.join("\n"))
  }, [user.role, user.agentDir, user.allowedRoots])

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setSaved(false)
    setError(null)
    const allowedRoots = roots.split("\n").map((root) => root.trim()).filter((root) => root.length > 0)
    const patch: AdminUserPatch = {
      ...(role === user.role ? {} : { role }),
      ...(agentDir === user.agentDir ? {} : { agentDir }),
      ...(allowedRoots.join("\n") === user.allowedRoots.join("\n") ? {} : { allowedRoots }),
    }
    if (Object.keys(patch).length === 0) {
      setSaved(true)
      return
    }
    try {
      if (await onSave(user, patch)) setSaved(true)
    } catch (cause) {
      if (!(cause instanceof ApiError) && !(cause instanceof Error)) throw cause
      setError(errorMessage(cause))
    }
  }

  return (
    <form className="grid min-w-0 gap-3 border-t border-hairline py-4" onSubmit={(event) => void save(event)} data-testid={`admin-edit-${user.id}`}>
      <label className="grid min-w-0 gap-2 text-sm text-heading">
        Role
        <select
          className="min-h-11 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
          value={role}
          onChange={(event) => setRole(event.currentTarget.value === "admin" ? "admin" : "member")}
          data-testid={`admin-role-${user.id}`}
        >
          <option value="admin">Admin</option>
          <option value="member">Member</option>
        </select>
      </label>
      <label className="grid min-w-0 gap-2 text-sm text-heading">
        Agent directory
        <input
          className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text"
          value={agentDir}
          onChange={(event) => setAgentDir(event.currentTarget.value)}
          data-testid={`admin-agent-dir-${user.id}`}
        />
      </label>
      <label className="grid min-w-0 gap-2 text-sm text-heading">
        Allowed roots, one path per line
        <textarea
          className="min-h-24 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 py-2 text-base text-text"
          value={roots}
          onChange={(event) => setRoots(event.currentTarget.value)}
          data-testid={`admin-roots-${user.id}`}
        />
      </label>
      {error !== null && <p className="text-sm text-error" role="alert">{error}</p>}
      {saved && <p className="text-sm text-success" role="status">User updated</p>}
      <button
        className="min-h-11 w-fit rounded-[var(--radius-control)] border border-control-edge px-4 text-heading hover:bg-selection"
        type="submit"
        data-testid={`admin-user-save-${user.id}`}
      >
        Save user
      </button>
    </form>
  )
}
