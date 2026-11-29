import { isRecord, requiredInteger, requiredString } from "./api-model-primitives"
import type { OmoSchedules } from "./automation-model"

export function parseOmoSchedules(value: unknown): OmoSchedules {
  if (!isRecord(value) || !Array.isArray(value["schedules"]) || !isRecord(value["runners"])) throw new TypeError("API omo schedules response is invalid")
  if (typeof value["willFire"] !== "boolean") throw new TypeError("API omo schedule runner state is invalid")
  return {
    schedules: value["schedules"].map((item) => {
      if (!isRecord(item)) throw new TypeError("API omo schedule is invalid")
      const everyMs = item["everyMs"]
      if (everyMs !== null && typeof everyMs !== "number") throw new TypeError("API omo schedule everyMs is invalid")
      const lastFiredAt = item["lastFiredAt"]
      const lastError = item["lastError"]
      const cancelled = item["cancelled"]
      const projectId = item["projectId"]
      if ((lastFiredAt !== undefined && lastFiredAt !== null && typeof lastFiredAt !== "number") ||
        (lastError !== undefined && lastError !== null && typeof lastError !== "string") ||
        (projectId !== null && typeof projectId !== "string")) {
        throw new TypeError("API omo schedule result is invalid")
      }
      if (typeof cancelled !== "boolean") throw new TypeError("API omo schedule cancellation state is invalid")
      return {
        id: requiredString(item, "id"), state: requiredString(item, "state"),
        dueAt: requiredInteger(item, "dueAt"), everyMs, fireCount: requiredInteger(item, "fireCount"),
        ...(lastFiredAt === undefined ? {} : { lastFiredAt }),
        ...(lastError === undefined ? {} : { lastError }),
        promptPreview: requiredString(item, "promptPreview"), sessionLink: requiredString(item, "sessionLink"),
        projectId, sessionId: requiredString(item, "sessionId"),
        cancelled,
      }
    }),
    runners: { live: requiredInteger(value["runners"], "live"), total: requiredInteger(value["runners"], "total") },
    willFire: value["willFire"] === true, invalidRecords: requiredInteger(value, "invalidRecords"),
  }
}
