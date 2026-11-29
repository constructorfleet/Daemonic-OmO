import { describe, expect, it } from "bun:test"
import { parseLoop } from "./automation-run-model"
import { parseOmoSchedules } from "./automation-omo-model"
import { parsePreviewItems } from "./automation-schedule-model"

describe("automation API models", () => {
  it("preserves the server DST annotation in schedule previews", () => {
    const items = parsePreviewItems({
      items: [{
        at: "2027-03-14T10:00:00.000Z",
        local: "2027-03-14 03:00",
        offset: "-07:00",
        dstNote: "gap_shifted",
      }],
    })

    expect(items).toEqual([{
      at: "2027-03-14T10:00:00.000Z",
      local: "2027-03-14 03:00",
      offset: "-07:00",
      dstNote: "gap_shifted",
    }])
  })

  it("keeps native schedule runner liveness separate from stale runner records", () => {
    const schedules = parseOmoSchedules({
      schedules: [{
        id: "sch_abcdefghijkl",
        state: "pending",
        dueAt: 1_795_803_600_000,
        everyMs: null,
        fireCount: 2,
        lastFiredAt: 1_795_800_000_000,
        lastError: "previous failure",
        promptPreview: "Review project changes",
        sessionLink: "session:fixture",
        projectId: null,
        sessionId: "fixture-session",
        cancelled: false,
      }],
      runners: { live: 0, total: 1 },
      willFire: false,
      invalidRecords: 0,
    })

    expect(schedules.willFire).toBe(false)
    expect(schedules.runners).toEqual({ live: 0, total: 1 })
    expect(schedules.schedules[0]?.lastError).toBe("previous failure")
    expect(schedules.schedules[0]).toMatchObject({ projectId: null, sessionId: "fixture-session" })
  })

  it("retains configured loop budgets and marker predicates from the API", () => {
    const loop = parseLoop({
      id: "loop-1",
      projectId: "project-1",
      spec: { prompt: "Complete the task", timeoutMs: 7_200_000 },
      doneWhen: [{ kind: "marker" }],
      maxIterations: 12,
      maxWallMs: 14_400_000,
      maxConsecutiveFailures: 4,
      cadenceMs: 1_000,
      backoff: { initialMs: 500, factor: 2, maxMs: 30_000 },
      sessionMode: "fresh",
      carryForwardBytes: 2_048,
      state: "succeeded",
      iteration: 3,
      consecutiveFailures: 0,
      startedAt: "2026-11-27T12:00:00.000Z",
      endedAt: "2026-11-27T12:01:00.000Z",
      stopReason: "marker",
      nextIterationAt: null,
      revision: 4,
    })

    expect(loop.maxIterations).toBe(12)
    expect(loop.maxWallMs).toBe(14_400_000)
    expect(loop.doneWhen).toEqual([{ kind: "marker" }])
    expect(loop.stopReason).toBe("marker")
  })
})
