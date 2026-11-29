import { parseUserSettings } from "./user-model"
import type { UserSettings, UserSettingsInput } from "./user-model"

type SettingsApiDeps = {
  readonly request: (path: string, init?: RequestInit) => Promise<Response>
  readonly json: (response: Response) => Promise<unknown>
  readonly csrfHeaders: () => Promise<Headers>
}

export function createSettingsApi({ request, json, csrfHeaders }: SettingsApiDeps) {
  return {
    async getUserSettings(): Promise<UserSettings> {
      return parseUserSettings(await json(await request("/api/v1/me/settings")))
    },

    async updateUserSettings(input: UserSettingsInput): Promise<UserSettings> {
      const headers = await csrfHeaders()
      return parseUserSettings(await json(await request("/api/v1/me/settings", {
        method: "PATCH",
        headers,
        body: JSON.stringify(input),
      })))
    },
  }
}
