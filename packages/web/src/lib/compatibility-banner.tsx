import { ApiError } from "./api"
import { isRecord } from "./api-model"

type CompatibilitySummary = {
  readonly version: string
  readonly tested: string
  readonly failures: readonly { readonly name: string; readonly detail: string }[]
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message
  return "The request could not be completed"
}

function compatibilitySummary(value: unknown): CompatibilitySummary | null {
  if (!isRecord(value)) return null
  const checks = Array.isArray(value["checks"]) ? value["checks"] : []
  const failures = checks.flatMap((check) => {
    if (!isRecord(check) || check["ok"] !== false) return []
    return [{
      name: typeof check["name"] === "string" ? check["name"] : "Compatibility check",
      detail: typeof check["detail"] === "string" ? check["detail"] : "Check failed",
    }]
  })
  return {
    version: typeof value["omoVersion"] === "string" ? value["omoVersion"] : "unknown",
    tested: typeof value["testedVersion"] === "string" ? value["testedVersion"] : "unknown",
    failures,
  }
}

export function CompatibilityBanner({ report, error }: { readonly report: unknown; readonly error: unknown }) {
  if (error !== null) {
    return <p className="max-w-prose border-b border-hairline py-3 text-sm text-muted max-[30rem]:min-h-[calc(2lh+var(--space-6)+1px)]" role="status">Compatibility status unavailable: {errorMessage(error)}</p>
  }
  if (report === null) {
    return <p className="max-w-prose border-b border-hairline py-3 text-sm text-muted max-[30rem]:min-h-[calc(2lh+var(--space-6)+1px)]" role="status">Compatibility report has not run yet.</p>
  }
  const summary = compatibilitySummary(report)
  if (summary === null) return null
  return (
    <section className="grid gap-2 border-b border-hairline py-3" aria-label="Compatibility status">
      <p className="max-w-prose text-sm text-heading">omo {summary.version}; tested against {summary.tested}</p>
      {summary.failures.map((failure) => (
        <p className="max-w-prose text-sm text-error" key={failure.name}>
          {failure.name}: {failure.detail}
        </p>
      ))}
    </section>
  )
}
