import { afterEach, describe, expect, test } from "bun:test"
import { stat } from "node:fs/promises"
import { join } from "node:path"
import { field, member, server, stopServers } from "../api/harness"
import type { E2eServer } from "../support/e2e-server"
import { apiCall, errorResponse, record } from "./harness"

afterEach(stopServers)

async function withAdmin<T>(action: (target: E2eServer, admin: Awaited<ReturnType<typeof member>>) => Promise<T>): Promise<T> {
  const target = await server()
  const admin = await member(target, "e2e-admin")
  return action(target, admin)
}

describe("admin user routes", () => {
  test("members receive forbidden on every admin endpoint", async () => {
    const target = await server()
    const alice = await member(target, "alice")
    const requests = [
      apiCall(target, alice, "GET", "/api/v1/admin/users"),
      apiCall(target, alice, "POST", "/api/v1/admin/users", {
        issuer: target.idp.issuer,
        sub: "forbidden-user",
      }),
      apiCall(target, alice, "PATCH", `/api/v1/admin/users/${alice.user.id}`, { role: "admin" }),
      apiCall(target, alice, "GET", "/api/v1/admin/compat"),
    ]
    const responses = await Promise.all(requests)
    const errors = await Promise.all(responses.map(errorResponse))

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403])
    expect(errors.map((error) => error.code)).toEqual(["forbidden", "forbidden", "forbidden", "forbidden"])
  })

  test("admins list users, provision a directory, and patch role and roots", async () => {
    await withAdmin(async (target, admin) => {
      const agentDir = join(target.home, "agents", "created-through-admin")
      const provision = await apiCall(target, admin, "POST", "/api/v1/admin/users", {
        issuer: target.idp.issuer,
        sub: "new-user",
        email: "new-user@example.test",
        agentDir,
      })
      const created = record(await provision.json())
      const createdId = String(created["id"])
      const mode = (await stat(agentDir)).mode & 0o777
      const updatedAgentDir = join(target.home, "agents", "moved-through-admin")
      const patched = await apiCall(target, admin, "PATCH", `/api/v1/admin/users/${createdId}`, {
        role: "admin",
        agentDir: updatedAgentDir,
        allowedRoots: ["/projects/one"],
      })
      const list = record(await (await apiCall(target, admin, "GET", "/api/v1/admin/users")).json())
      const items = list["items"]
      const listed = Array.isArray(items) ? items.find((item) => field(item, "id") === createdId) : undefined
      const updatedMode = (await stat(updatedAgentDir)).mode & 0o777
      const audit = target.app.ctx.repos.audit.listByUser(admin.user.id, 20)
        .filter((entry) => entry.entityId === createdId)

      expect(provision.status).toBe(201)
      expect(mode).toBe(0o700)
      expect(updatedMode).toBe(0o700)
      expect(patched.status).toBe(200)
      expect(field(listed, "role")).toBe("admin")
      expect(field(listed, "agentDir")).toBe(updatedAgentDir)
      expect(field(listed, "allowedRoots")).toEqual(["/projects/one"])
      expect(field(listed, "providers")).toEqual([])
      expect(audit.map((entry) => entry.action).sort()).toEqual(["user.provisioned", "user.updated"])
    })
  })

  test("the sole admin cannot demote themself and the rejection is unaudited", async () => {
    await withAdmin(async (target, admin) => {
      const before = target.app.ctx.repos.audit.listByUser(admin.user.id, 100).length
      const response = await apiCall(target, admin, "PATCH", `/api/v1/admin/users/${admin.user.id}`, {
        role: "member",
      })
      expect(response.status).toBe(409)
      const body = record(await response.json())
      const error = record(field(body, "error"))
      const after = target.app.ctx.repos.audit.listByUser(admin.user.id, 100).length

      expect(error["code"]).toBe("state_conflict")
      expect(error["message"]).toMatch(/last administrator/i)
      expect(target.app.ctx.repos.users.get(admin.user.id)?.role).toBe("admin")
      expect(after).toBe(before)
    })
  })

  test("an admin can be demoted while another admin remains", async () => {
    await withAdmin(async (target, admin) => {
      const provision = await apiCall(target, admin, "POST", "/api/v1/admin/users", {
        issuer: target.idp.issuer,
        sub: "second-admin",
        email: "second-admin@example.test",
      })
      const created = record(await provision.json())
      const secondId = String(created["id"])
      const promoted = await apiCall(target, admin, "PATCH", `/api/v1/admin/users/${secondId}`, {
        role: "admin",
      })
      const demoted = await apiCall(target, admin, "PATCH", `/api/v1/admin/users/${secondId}`, {
        role: "member",
      })
      const user = target.app.ctx.repos.users.list().find((candidate) => candidate.oidcSub === "second-admin")

      expect(provision.status).toBe(201)
      expect(promoted.status).toBe(200)
      expect(demoted.status).toBe(200)
      expect(target.app.ctx.repos.users.get(admin.user.id)?.role).toBe("admin")
      expect(user?.role).toBe("member")
    })
  })

  test("admin listing reports provider readiness without returning credentials", async () => {
    await withAdmin(async (target, admin) => {
      const authFile = join(admin.user.agentDir, "auth.json")
      await target.fs.write(authFile, JSON.stringify({ "provider-test": { apiKey: "secret-must-not-leak" } }))

      const response = await apiCall(target, admin, "GET", "/api/v1/admin/users")
      const body: unknown = await response.json()
      const list = record(body)
      const items = list["items"]
      const listed = Array.isArray(items) ? items.find((item) => field(item, "id") === admin.user.id) : undefined

      expect(response.status).toBe(200)
      expect(field(listed, "providers")).toEqual([{ provider: "provider-test", ready: false }])
      expect(JSON.stringify(body)).not.toContain("secret-must-not-leak")
    })
  })
})
