import { isRecord } from "./api"

export type CompatRow = {
  readonly name: string
  readonly ok: boolean
  readonly detail: string
}

export function parseCompat(value: unknown): readonly CompatRow[] {
  if (!isRecord(value) || !Array.isArray(value["probes"])) return []
  return value["probes"].flatMap((item): CompatRow[] => {
    if (!isRecord(item) || typeof item["ok"] !== "boolean") return []
    if (typeof item["name"] !== "string" || typeof item["detail"] !== "string") return []
    return [{ name: item["name"], ok: item["ok"], detail: item["detail"] }]
  })
}

export function AdminCompatibilityPanel({
  rows,
  loading,
  error,
}: {
  readonly rows: readonly CompatRow[] | undefined
  readonly loading: boolean
  readonly error: Error | null
}) {
  return (
    <section className="grid min-w-0 gap-4 border-t border-hairline pt-5" aria-labelledby="admin-compat-heading" data-testid="admin-compat">
      <h2 id="admin-compat-heading" className="text-lg font-semibold text-heading">Daemon compatibility</h2>
      {loading && <p role="status">Loading compatibility checks…</p>}
      {error !== null && <p className="text-sm text-error" role="alert">{error.message}</p>}
      {rows !== undefined && (
        <>
          <table className="hidden w-full border-collapse text-left text-sm sm:table">
            <thead className="border-b border-hairline text-heading">
              <tr>
                <th className="px-2 py-3 font-semibold">Check</th>
                <th className="px-2 py-3 font-semibold">Status</th>
                <th className="px-2 py-3 font-semibold">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr className="border-b border-hairline align-top" key={item.name} data-testid="admin-compat-row">
                  <td className="break-all px-2 py-3 text-text">{item.name}</td>
                  <td className={item.ok ? "px-2 py-3 text-success" : "px-2 py-3 text-error"}>
                    {item.ok ? "Ready" : "Needs attention"}
                  </td>
                  <td className="break-words px-2 py-3 text-text">{item.detail}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="px-2 py-3 text-muted" colSpan={3}>No compatibility report is available.</td></tr>}
            </tbody>
          </table>
          <div className="grid min-w-0 gap-4 sm:hidden">
            {rows.map((item) => (
              <article className="grid min-w-0 gap-2 border-b border-hairline pb-3" key={item.name} data-testid="admin-compat-row">
                <h3 className="m-0 break-words text-base font-semibold text-heading">{item.name}</h3>
                <p className={item.ok ? "m-0 text-sm text-success" : "m-0 text-sm text-error"}>
                  {item.ok ? "Ready" : "Needs attention"}
                </p>
                <p className="m-0 break-words text-sm text-text">{item.detail}</p>
              </article>
            ))}
            {rows.length === 0 && <p className="text-sm text-muted">No compatibility report is available.</p>}
          </div>
        </>
      )}
    </section>
  )
}
