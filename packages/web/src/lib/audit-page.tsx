import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ApiError, createApiClient } from "./api"
import type { AuditRecord } from "./run-model"

type AuditApi = Pick<ReturnType<typeof createApiClient>, "me" | "listAudit">
type AuditPageProps = { readonly api?: AuditApi }

const defaultApi = createApiClient()

function errorText(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "Audit entries could not be loaded"
}

function AuditRows({ entries }: { readonly entries: readonly AuditRecord[] }) {
  return (
    <ol className="m-0 grid min-w-0 list-none gap-0 p-0" aria-label="Audit entries">
      {entries.map((entry) => (
        <li className="grid min-w-0 gap-2 border-b border-hairline py-4 sm:grid-cols-[minmax(10rem,0.7fr)_minmax(0,1fr)]" key={entry.id} data-testid="audit-row">
          <div className="grid min-w-0 content-start gap-1">
            <time className="block min-w-0 max-w-full [overflow-wrap:anywhere] text-sm tabular-nums text-muted" dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
            <span className="break-all text-sm text-muted">User {entry.userId}</span>
          </div>
          <div className="grid min-w-0 gap-1">
            <h2 className="m-0 break-words text-lg font-semibold text-heading">{entry.action}</h2>
            <p className="m-0 break-all text-sm text-text">{entry.entityKind}: {entry.entityId}</p>
            <pre className="m-0 min-w-0 max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-text">{JSON.stringify(entry.detail, null, 2)}</pre>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function AuditPage({ api = defaultApi }: AuditPageProps) {
  const [action, setAction] = useState("")
  const [userId, setUserId] = useState("")
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.me() })
  const admin = me.data?.role === "admin"
  const audit = useQuery({
    queryKey: ["audit", admin ? userId : ""],
    queryFn: () => api.listAudit(admin && userId.trim().length > 0 ? userId.trim() : undefined),
    enabled: me.data !== undefined,
  })
  const actions = useMemo(() => [...new Set((audit.data ?? []).map((entry) => entry.action))].sort(), [audit.data])
  const visible = (audit.data ?? []).filter((entry) => action.length === 0 || entry.action === action)

  return (
    <section className="grid min-w-0 gap-5" aria-label="Audit history">
      <p className="m-0 max-w-prose text-sm text-muted">Actions are recorded by the daemon and scoped to your account.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm text-heading">
          Action
          <select className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={action} onChange={(event) => setAction(event.currentTarget.value)}>
            <option value="">All actions</option>
            {actions.map((value) => <option value={value} key={value}>{value}</option>)}
          </select>
        </label>
        {admin && (
          <label className="grid gap-2 text-sm text-heading">
            User ID
            <input className="min-h-11 min-w-0 rounded-[var(--radius-control)] border border-control-edge bg-panel px-3 text-base text-text" value={userId} onChange={(event) => setUserId(event.currentTarget.value)} />
          </label>
        )}
      </div>
      {me.isPending && <p className="m-0 text-sm text-muted" role="status">Loading account…</p>}
      {me.error !== null && <p className="m-0 text-sm text-error" role="alert">{errorText(me.error)}</p>}
      {audit.isPending && <p className="m-0 text-sm text-muted" role="status">Loading audit history…</p>}
      {audit.error !== null && <p className="m-0 text-sm text-error" role="alert">{errorText(audit.error)}</p>}
      {audit.data !== undefined && visible.length === 0 && <p className="m-0 border-t border-hairline py-4 text-sm text-muted">No audit entries match these filters.</p>}
      {visible.length > 0 && <AuditRows entries={visible} />}
    </section>
  )
}
