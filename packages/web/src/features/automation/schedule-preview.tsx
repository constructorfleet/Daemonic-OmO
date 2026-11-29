import { ApiError } from "../../lib/api"
import { errorMessage } from "../../lib/automation-model"
import type { PreviewItem } from "../../lib/automation-model"
import { formatScheduleTime } from "./schedule-time"
import { isInvalidCronError } from "./schedule-validation"

export function SchedulePreview({
  items,
  pending,
  error,
  timeZone,
}: {
  readonly items: readonly PreviewItem[] | undefined
  readonly pending: boolean
  readonly error: unknown
  readonly timeZone: string
}) {
  return (
    <section className="grid gap-3" aria-labelledby="preview-heading">
      <h3 id="preview-heading" className="text-base font-semibold text-heading">Next 10 fires</h3>
      {pending && <p role="status" className="text-sm text-muted">Requesting preview from the daemon…</p>}
      {error !== null && isInvalidCronError(error) && (
        <p role="status" className="text-sm text-muted">Preview unavailable until the cron expression is corrected.</p>
      )}
      {error !== null && !isInvalidCronError(error) && (
        <p role="alert" className="text-sm text-error">{error instanceof ApiError ? error.message : errorMessage(error)}</p>
      )}
      {items === undefined && !pending && error === null && (
        <p role="status" className="text-sm text-muted">Enter a valid trigger to preview upcoming fires.</p>
      )}
      {items?.length === 0 && <p className="text-sm text-muted">No future fires are available.</p>}
      {items?.map((item) => (
        <p className="flex flex-wrap justify-between gap-2 border-b border-hairline py-2 text-sm" key={`${item.at}-${item.offset}`}>
          <time dateTime={item.at}>{formatScheduleTime(item.at, timeZone)}</time>
          {item.dstNote !== undefined && <span className="text-tool">{item.dstNote.replaceAll("_", " ")}</span>}
        </p>
      ))}
    </section>
  )
}
