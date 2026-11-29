export function formatScheduleTime(value: number | string, timeZone?: string): string {
  const date = new Date(value)
  const options: Intl.DateTimeFormatOptions = timeZone === undefined
    ? { dateStyle: "medium", timeStyle: "short" }
    : {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    }
  return new Intl.DateTimeFormat(undefined, options).format(date)
}
