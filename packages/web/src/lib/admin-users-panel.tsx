import { AdminUserEditor } from "./admin-user-editor"
import type { AdminUser, AdminUserPatch } from "./api"

function providersText(user: AdminUser): string {
  if (user.providers.length === 0) return "No providers found"
  return user.providers.map(({ provider, ready }) => `${provider}: ${ready ? "Ready" : "Not ready"}`).join(", ")
}

function loginTime(value: string | null): string {
  return value === null ? "Never" : new Date(value).toLocaleString()
}

function DesktopUsersTable({ users }: { readonly users: readonly AdminUser[] }) {
  return (
    <div className="hidden min-w-0 md:block">
      <table className="w-full table-fixed border-collapse text-left text-sm" data-testid="admin-users">
        <thead className="border-b border-hairline text-heading">
          <tr>
            <th className="px-2 py-3 font-semibold">Email</th>
            <th className="px-2 py-3 font-semibold">Role</th>
            <th className="px-2 py-3 font-semibold">Agent directory</th>
            <th className="px-2 py-3 font-semibold">Provider readiness</th>
            <th className="px-2 py-3 font-semibold">Last login</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr className="border-b border-hairline align-top" key={user.id} data-testid={`admin-user-${user.id}`}>
              <td className="break-all px-2 py-3 text-text">{user.email || user.name}</td>
              <td className="break-all px-2 py-3 text-text">{user.role}</td>
              <td className="break-all px-2 py-3 text-text">{user.agentDir}</td>
              <td className="px-2 py-3 text-text" data-testid={`admin-provider-readiness-${user.id}`}>{providersText(user)}</td>
              <td className="px-2 py-3 text-text">{loginTime(user.lastLoginAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MobileUsersList({ users }: { readonly users: readonly AdminUser[] }) {
  return (
    <div className="grid min-w-0 gap-4 md:hidden" aria-label="Users">
      {users.map((user) => (
        <article className="grid min-w-0 gap-2 border-b border-hairline pb-4" key={user.id} data-testid={`admin-mobile-user-${user.id}`}>
          <h3 className="m-0 break-all text-base font-semibold text-heading">{user.email || user.name}</h3>
          <dl className="grid min-w-0 gap-2 text-sm">
            <div className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2">
              <dt className="text-muted">Role</dt><dd className="m-0 break-words text-text">{user.role}</dd>
            </div>
            <div className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2">
              <dt className="text-muted">Agent directory</dt><dd className="m-0 break-all text-text">{user.agentDir}</dd>
            </div>
            <div className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2">
              <dt className="text-muted">Providers</dt>
              <dd className="m-0 break-words text-text" data-testid={`admin-provider-readiness-mobile-${user.id}`}>
                {providersText(user)}
              </dd>
            </div>
            <div className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] gap-2">
              <dt className="text-muted">Last login</dt><dd className="m-0 break-words text-text">{loginTime(user.lastLoginAt)}</dd>
            </div>
          </dl>
        </article>
      ))}
    </div>
  )
}

export function AdminUsersPanel({
  users,
  loading,
  error,
  onSave,
}: {
  readonly users: readonly AdminUser[] | undefined
  readonly loading: boolean
  readonly error: Error | null
  readonly onSave: (user: AdminUser, patch: AdminUserPatch) => Promise<boolean>
}) {
  return (
    <section className="grid min-w-0 gap-4" aria-labelledby="admin-users-heading">
      <h2 id="admin-users-heading" className="text-lg font-semibold text-heading">Provisioned users</h2>
      {loading && <p role="status">Loading users…</p>}
      {error !== null && <p className="text-sm text-error" role="alert">{error.message}</p>}
      {users !== undefined && users.length === 0 && <p className="text-sm text-muted">No users have been provisioned.</p>}
      {users !== undefined && users.length > 0 && (
        <div className="grid min-w-0 gap-4">
          <DesktopUsersTable users={users} />
          <MobileUsersList users={users} />
          {users.map((user) => <AdminUserEditor key={user.id} user={user} onSave={onSave} />)}
        </div>
      )}
    </section>
  )
}
