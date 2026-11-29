import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import { stat } from "node:fs/promises"
import { join } from "node:path"
import { sessionDocId } from "../../src/observer/doc-factory"
import { field, member, memberHeaders, server, SseReader, stopServers } from "../api/harness"
import { appendJson, assistant } from "../observer/support"
import { apiCall, errorResponse, record } from "./harness"

afterEach(stopServers)

describe("per-user settings API", () => {
  test("updates settings, audits the change, and broadcasts the user entity", async () => {
    const target = await server()
    const alice = await member(target, "alice")
    const since = target.app.ctx.feed.head({ kind: "user", userId: alice.user.id })
    const stream = await SseReader.open(target, memberHeaders(target, alice), `?since=${since}`)
    await stream.next()

    const response = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", {
      maxRunning: 5,
      readBytes: 131_072,
      loopBackoffFactor: 1.5,
      defaultOverlap: "parallel",
      defaultMisfire: "skip",
      defaultModel: "openai/gpt-test",
      defaultReasoning: "high",
      timezone: "America/New_York",
    })
    const settings = record(await response.json())
    const frame = await stream.next()
    await stream.cancel()
    const audit = target.app.ctx.repos.audit.listByUser(alice.user.id, 10)
      .find((entry) => entry.action === "user.settings.updated")

    expect(response.status).toBe(200)
    expect(settings["readBytes"]).toBe(131_072)
    expect(settings["loopBackoffFactor"]).toBe(1.5)
    expect(settings["defaultOverlap"]).toBe("parallel")
    expect(settings["defaultMisfire"]).toBe("skip")
    expect(settings["defaultModel"]).toBe("openai/gpt-test")
    expect(settings["defaultReasoning"]).toBe("high")
    expect(settings["timezone"]).toBe("America/New_York")
    expect(frame?.event).toBe("entity")
    expect(field(frame?.data, "type")).toBe("user.upserted")
    expect(audit?.detail).toEqual({
      fields: [
        "maxRunning",
        "readBytes",
        "loopBackoffFactor",
        "defaultOverlap",
        "defaultMisfire",
        "defaultModel",
        "defaultReasoning",
        "timezone",
      ],
    })
  })

  test("rejects every malformed setting at the API boundary", async () => {
    const target = await server()
    const alice = await member(target, "alice")
    const invalid = [
      { maxRunning: 0 },
      { maxRunningPerProject: "2" },
      { runTimeoutMs: Number.MAX_SAFE_INTEGER + 1 },
      { readBytes: -1 },
      { loopMaxIterations: 0 },
      { loopMaxWallMs: 0 },
      { loopMaxConsecutiveFailures: 0 },
      { loopCheckTimeoutMs: 0 },
      { loopCadenceMs: -1 },
      { loopBackoffInitialMs: 0 },
      { loopBackoffFactor: 0.99 },
      { loopBackoffMaxMs: 0 },
      { loopCarryForwardBytes: -1 },
      { defaultOverlap: "ignore" },
      { defaultMisfire: "run_all" },
      { defaultModel: "  " },
      { defaultReasoning: "maximum" },
      { timezone: "Not/A_Zone" },
    ] as const

    for (const input of invalid) {
      const response = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", input)
      const error = await errorResponse(response)
      expect([response.status, error.code]).toEqual([400, "invalid_arguments"])
    }
  })

  test("rejects each setting above its matching configurable hard cap", async () => {
    const target = await server()
    const alice = await member(target, "alice")
    const cases = [
      ["maxRunning", "maxRunning"],
      ["maxRunningPerProject", "maxRunningPerProject"],
      ["runTimeoutMs", "runTimeoutMs"],
      ["readBytes", "readBytes"],
      ["loopMaxIterations", "loopMaxIterations"],
      ["loopMaxWallMs", "loopMaxWallMs"],
      ["loopMaxConsecutiveFailures", "loopMaxConsecutiveFailures"],
      ["loopCheckTimeoutMs", "loopCheckTimeoutMs"],
      ["loopCadenceMs", "loopCadenceMs"],
      ["loopBackoffInitialMs", "loopBackoffMs"],
      ["loopBackoffMaxMs", "loopBackoffMs"],
      ["loopBackoffFactor", "loopBackoffFactor"],
      ["loopCarryForwardBytes", "loopCarryForwardBytes"],
    ] as const

    for (const [fieldName, capName] of cases) {
      const cap = target.app.ctx.config.hardCaps[capName]
      const response = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", { [fieldName]: cap + 1 })
      const error = await errorResponse(response)
      expect([response.status, error.code, field(error.details, "field"), field(error.details, "hardCapField")])
        .toEqual([400, "invalid_arguments", fieldName, capName])
    }
  })

  test("rejects unknown settings without changing the stored user", async () => {
    const target = await server()
    const alice = await member(target, "alice")

    const response = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", { surpriseLimit: 2 })
    const error = await errorResponse(response)

    expect([response.status, error.code]).toEqual([400, "invalid_arguments"])
    expect(target.app.ctx.repos.users.get(alice.user.id)?.settings).toEqual({})
  })

  test("accepts zero cadence and returns it from settings reads", async () => {
    const target = await server()
    const alice = await member(target, "alice")

    const patched = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", { loopCadenceMs: 0 })
    const read = await apiCall(target, alice, "GET", "/api/v1/me/settings")

    expect(patched.status).toBe(200)
    expect(field(await read.json(), "loopCadenceMs")).toBe(0)
  })

  test("accepts zero carry-forward bytes because loop requests allow zero", async () => {
    const target = await server()
    const alice = await member(target, "alice")

    const patched = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", { loopCarryForwardBytes: 0 })
    const read = await apiCall(target, alice, "GET", "/api/v1/me/settings")

    expect(patched.status).toBe(200)
    expect(field(await read.json(), "loopCarryForwardBytes")).toBe(0)
  })

  test("uses the saved read budget when opening a transcript later", async () => {
    const target = await server()
    const alice = await member(target, "alice")
    const sessionDir = join(alice.user.agentDir, "sessions", "2026-11-25T08-00-00-settings-budget")
    mkdirSync(sessionDir, { recursive: true })
    const sessionFile = join(sessionDir, "2026-11-25T08-00-00-000Z_sess-budget.jsonl")
    writeFileSync(sessionFile, `${JSON.stringify({
      type: "session",
      id: "sess-budget",
      cwd: "/project",
      version: 1,
    })}\n`)
    const statBefore = await stat(sessionFile)
    for (let index = 0; index < 12; index += 1) {
      appendJson(sessionFile, assistant(`budget-${index}`, [{ type: "text", text: "x".repeat(10_000) }]))
    }
    const patch = await apiCall(target, alice, "PATCH", "/api/v1/me/settings", { readBytes: 65_536 })
    const document = await apiCall(
      target,
      alice,
      "GET",
      `/api/v1/docs/${encodeURIComponent(sessionDocId(alice.user.agentDir, "sess-budget"))}`,
    )
    const snapshot = field(await document.json(), "snapshot")

    expect(patch.status).toBe(200)
    expect(statBefore.size).toBeLessThan(65_536)
    expect(document.status).toBe(200)
    expect(field(snapshot, "hasOlder")).toBe(true)
  })
})
