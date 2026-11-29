import { isRecord, requiredInteger } from "./api-model-primitives"
import { parseLoop, parseRun } from "./automation-run-model"
import { parseOmoSchedules } from "./automation-omo-model"
import { parsePreviewItems, parseSchedule } from "./automation-schedule-model"
import type { Loop, OmoSchedules, PreviewItem, Run, Schedule, ScheduleEvent, ScheduleTrigger } from "./automation-model"
import type { ApiTransport } from "./api-transport"

function items<T>(value: unknown, parse: (item: unknown) => T, field = "items"): readonly T[] {
  if (!isRecord(value) || !Array.isArray(value[field])) throw new TypeError(`API response must include ${field}`)
  return value[field].map(parse)
}

export function createAutomationApi(transport: ApiTransport) {
  const { request, json, csrfHeaders } = transport
  async function mutate(path: string, method: string, body?: unknown): Promise<unknown> {
    const headers = await csrfHeaders()
    return json(await request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }))
  }

  return {
    async listSchedules(projectId: string): Promise<readonly Schedule[]> {
      const body = await json(await request(`/api/v1/projects/${encodeURIComponent(projectId)}/schedules`))
      return items(body, parseSchedule)
    },
    async createSchedule(projectId: string, input: Readonly<Record<string, unknown>>): Promise<Schedule> {
      return parseSchedule(await mutate(`/api/v1/projects/${encodeURIComponent(projectId)}/schedules`, "POST", input))
    },
    async updateSchedule(id: string, input: Readonly<Record<string, unknown>>): Promise<Schedule> {
      return parseSchedule(await mutate(`/api/v1/schedules/${encodeURIComponent(id)}`, "PATCH", input))
    },
    async pauseSchedule(id: string): Promise<Schedule> {
      return parseSchedule(await mutate(`/api/v1/schedules/${encodeURIComponent(id)}/pause`, "POST"))
    },
    async resumeSchedule(id: string): Promise<Schedule> {
      return parseSchedule(await mutate(`/api/v1/schedules/${encodeURIComponent(id)}/resume`, "POST"))
    },
    async fireSchedule(id: string): Promise<unknown> {
      return mutate(`/api/v1/schedules/${encodeURIComponent(id)}/fire`, "POST")
    },
    async previewSchedule(id: string): Promise<readonly PreviewItem[]> {
      return parsePreviewItems(await json(await request(`/api/v1/schedules/${encodeURIComponent(id)}/preview?count=10`)))
    },
    async previewScheduleDraft(projectId: string, trigger: ScheduleTrigger): Promise<readonly PreviewItem[]> {
      return parsePreviewItems(await mutate(`/api/v1/projects/${encodeURIComponent(projectId)}/schedules/preview`, "POST", { trigger }))
    },
    async listLoops(projectId: string): Promise<readonly Loop[]> {
      const query = new URLSearchParams({ projectId })
      return items(await json(await request(`/api/v1/loops?${query}`)), parseLoop)
    },
    async createLoop(projectId: string, input: Readonly<Record<string, unknown>>): Promise<Loop> {
      return parseLoop(await mutate(`/api/v1/projects/${encodeURIComponent(projectId)}/loops`, "POST", input))
    },
    async cancelLoop(id: string): Promise<Loop> {
      const value = await mutate(`/api/v1/loops/${encodeURIComponent(id)}/cancel`, "POST")
      if (!isRecord(value)) throw new TypeError("API cancel loop response is invalid")
      return parseLoop(value["loop"])
    },
    async listRuns(projectId: string): Promise<readonly Run[]> {
      const query = new URLSearchParams({ projectId })
      return items(await json(await request(`/api/v1/runs?${query}`)), parseRun)
    },
    async listScheduleEvents(): Promise<readonly ScheduleEvent[]> {
      const collected: ScheduleEvent[] = []
      let since = 0
      let hasMore = true
      while (hasMore) {
        const query = new URLSearchParams({ since: String(since) })
        const response = await json(await request(`/api/v1/events?${query}`))
        if (!isRecord(response) || !Array.isArray(response["events"])) {
          throw new TypeError("API events response must include events")
        }
        for (const event of response["events"]) {
          if (!isRecord(event) || typeof event["type"] !== "string" || typeof event["entityId"] !== "string" ||
            typeof event["at"] !== "string" || !isRecord(event["data"])) continue
          if (event["type"] === "schedule.slots_skipped") {
            collected.push({ type: event["type"], entityId: event["entityId"], at: event["at"], data: event["data"] })
          }
        }
        const nextSince = requiredInteger(response, "nextSince")
        hasMore = response["hasMore"] === true
        if (hasMore && nextSince <= since) throw new TypeError("API events cursor did not advance")
        since = nextSince
      }
      return collected
    },
    async listOmoSchedules(): Promise<OmoSchedules> {
      return parseOmoSchedules(await json(await request("/api/v1/omo/schedules")))
    },
    async cancelOmoSchedule(id: string): Promise<void> {
      await mutate(`/api/v1/omo/schedules/${encodeURIComponent(id)}/cancel`, "POST")
    },
  }
}

export type AutomationApi = ReturnType<typeof createAutomationApi>
