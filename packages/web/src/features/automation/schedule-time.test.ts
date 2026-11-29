import { describe, expect, it } from "bun:test"
import { formatScheduleTime } from "./schedule-time"

describe("schedule time formatting", () => {
  it("formats a cron timestamp in its configured timezone", () => {
    const timestamp = Date.parse("2026-11-28T14:00:00.000Z")
    const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const timeZone = localTimeZone === "Etc/GMT+5" ? "Etc/GMT+7" : "Etc/GMT+5"
    const expected = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    }).format(timestamp)

    expect(formatScheduleTime(timestamp, timeZone)).toBe(expected)
  })
})
