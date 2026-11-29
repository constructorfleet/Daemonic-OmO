import { describe, expect, it } from "bun:test"
import { createApiClient } from "../../lib/api"

describe("graph session messaging", () => {
  it("sends a message through the owning browser session", async () => {
    const requests: { readonly url: string; readonly init: RequestInit | undefined }[] = []
    const client = createApiClient({
      fetcher: async (input, init) => {
        const url = String(input)
        requests.push({ url, init })
        return url === "/api/v1/me"
          ? Response.json({
            user: { id: "user-1", name: "Ari", email: "ari@example.test", role: "member" },
            role: "member",
            csrfToken: "csrf-1",
          })
          : Response.json({
            thread: "thread/1",
            delivery: "queued_offline",
            queuedForNextStart: true,
            expiresAt: "2026-11-28T00:00:00.000Z",
            deduplicated: false,
          })
      },
      redirect: () => {},
    })

    const result = await client.sendThreadMessage("thread/1", "Continue the selected task.")

    expect(result).toEqual({ delivery: "queued_offline" })
    expect(requests[1]?.url).toBe("/api/v1/threads/thread%2F1/send")
    expect(requests[1]?.init?.method).toBe("POST")
    expect(requests[1]?.init?.body).toBe(JSON.stringify({ text: "Continue the selected task.", mode: "auto" }))
    expect(new Headers(requests[1]?.init?.headers).get("X-CSRF-Token")).toBe("csrf-1")
    expect(new Headers(requests[1]?.init?.headers).get("Idempotency-Key")).not.toBeNull()
  })
})
