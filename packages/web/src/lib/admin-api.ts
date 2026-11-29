import { parseAdminUsers } from "./user-model"
import type { AdminUser, AdminUserPatch } from "./user-model"

type AdminApiDeps = {
  readonly request: (path: string, init?: RequestInit) => Promise<Response>
  readonly json: (response: Response) => Promise<unknown>
  readonly csrfHeaders: () => Promise<Headers>
}

export function createAdminApi({ request, json, csrfHeaders }: AdminApiDeps) {
  return {
    async listAdminUsers(): Promise<readonly AdminUser[]> {
      return parseAdminUsers(await json(await request("/api/v1/admin/users")))
    },

    async createAdminUser(input: {
      readonly issuer: string
      readonly sub: string
      readonly email?: string
      readonly agentDir?: string
    }): Promise<void> {
      const headers = await csrfHeaders()
      await request("/api/v1/admin/users", {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      })
    },

    async updateAdminUser(id: string, input: AdminUserPatch): Promise<void> {
      const headers = await csrfHeaders()
      await request(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(input),
      })
    },

    async adminCompatibility(): Promise<unknown> {
      return json(await request("/api/v1/admin/compat"))
    },
  }
}
