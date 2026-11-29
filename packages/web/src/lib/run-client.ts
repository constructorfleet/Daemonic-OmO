import type { ThinkingLevel } from "./api-model"
import { isRecord } from "./api-model-primitives"
import {
  parseAuditList,
  parseCancelledRun,
  parseKillSwitchState,
  parseRunDetail,
  parseRunList,
  parseThreadList,
} from "./run-model"
import type { AuditRecord, KillSwitchState, RunRecord, ThreadRecord } from "./run-model"

type RunClientTransport = {
  readonly request: (path: string, init?: RequestInit) => Promise<Response>
  readonly json: (response: Response) => Promise<unknown>
  readonly csrfHeaders: () => Promise<Headers>
}

function threadActionPath(thread: string, action: string, projectId?: string): string {
  const query = new URLSearchParams()
  if (projectId !== undefined) query.set("projectId", projectId)
  const suffix = query.toString().length === 0 ? "" : `?${query}`
  return `/api/v1/threads/${encodeURIComponent(thread)}/${action}${suffix}`
}

export function createRunClient({ request, json, csrfHeaders }: RunClientTransport) {
  return {
    async listRuns(filters: { readonly projectId?: string; readonly state?: string; readonly userId?: string } = {}): Promise<readonly RunRecord[]> {
      const query = new URLSearchParams()
      if (filters.projectId !== undefined) query.set("projectId", filters.projectId)
      if (filters.state !== undefined) query.set("state", filters.state)
      if (filters.userId !== undefined) query.set("userId", filters.userId)
      const suffix = query.toString().length === 0 ? "" : `?${query}`
      return parseRunList(await json(await request(`/api/v1/runs${suffix}`)))
    },

    async getRun(id: string): Promise<RunRecord> {
      return parseRunDetail(await json(await request(`/api/v1/runs/${encodeURIComponent(id)}`)))
    },

    async createRun(projectId: string, input: {
      readonly prompt: string
      readonly model?: string
      readonly reasoning?: ThinkingLevel
      readonly worktree?: boolean
    }): Promise<RunRecord> {
      const headers = await csrfHeaders()
      return parseRunDetail(await json(await request(`/api/v1/projects/${encodeURIComponent(projectId)}/runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      })))
    },

    async cancelRun(id: string): Promise<RunRecord> {
      const headers = await csrfHeaders()
      return parseCancelledRun(await json(await request(`/api/v1/runs/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        headers,
        body: "{}",
      })))
    },

    async retryRun(id: string): Promise<RunRecord> {
      const headers = await csrfHeaders()
      return parseRunDetail(await json(await request(`/api/v1/runs/${encodeURIComponent(id)}/retry`, {
        method: "POST",
        headers,
        body: "{}",
      })))
    },

    async killSwitchState(): Promise<KillSwitchState> {
      return parseKillSwitchState(await json(await request("/api/v1/kill-switch")))
    },

    async engageKillSwitch(): Promise<unknown> {
      const headers = await csrfHeaders()
      return json(await request("/api/v1/kill-switch", { method: "POST", headers, body: "{}" }))
    },

    async releaseKillSwitch(): Promise<void> {
      const headers = await csrfHeaders()
      await request("/api/v1/kill-switch/release", { method: "POST", headers, body: "{}" })
    },

    async listAudit(userId?: string): Promise<readonly AuditRecord[]> {
      const query = new URLSearchParams()
      if (userId !== undefined) query.set("userId", userId)
      const suffix = query.toString().length === 0 ? "" : `?${query}`
      return parseAuditList(await json(await request(`/api/v1/audit${suffix}`)))
    },

    async listThreads(projectId?: string): Promise<readonly ThreadRecord[]> {
      const query = new URLSearchParams()
      if (projectId !== undefined) query.set("projectId", projectId)
      const suffix = query.toString().length === 0 ? "" : `?${query}`
      return parseThreadList(await json(await request(`/api/v1/threads${suffix}`)))
    },

    async sendThread(
      thread: string,
      input: { readonly text: string; readonly mode: "auto" | "steer" | "follow_up" },
      projectId?: string,
    ): Promise<unknown> {
      const headers = await csrfHeaders()
      return json(await request(threadActionPath(thread, "send", projectId), {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      }))
    },

    async interruptThread(thread: string, projectId?: string): Promise<unknown> {
      const headers = await csrfHeaders()
      return json(await request(threadActionPath(thread, "interrupt", projectId), {
        method: "POST",
        headers,
        body: "{}",
      }))
    },

    async closeThread(
      thread: string,
      waitMs = 0,
      projectId?: string,
    ): Promise<{ readonly closed: boolean; readonly reason: string }> {
      const headers = await csrfHeaders()
      const result = await json(await request(threadActionPath(thread, "close", projectId), {
        method: "POST",
        headers,
        body: JSON.stringify({ graceful: true, wait_ms: waitMs }),
      }))
      if (!isRecord(result) || typeof result["closed"] !== "boolean" || typeof result["reason"] !== "string") {
        throw new TypeError("API close thread response is invalid")
      }
      return { closed: result["closed"], reason: result["reason"] }
    },

    async setThreadModel(thread: string, model: string, projectId?: string): Promise<unknown> {
      const headers = await csrfHeaders()
      return json(await request(threadActionPath(thread, "model", projectId), {
        method: "POST",
        headers,
        body: JSON.stringify({ model }),
      }))
    },
  }
}
