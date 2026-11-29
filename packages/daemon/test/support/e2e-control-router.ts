import { appendFile, mkdir, rm } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { ApiError, knownErrorResponse } from "../../src/api/errors"
import { json, Router } from "../../src/api/routes"
import type { App } from "../../src/app"
import { threadId } from "../../src/core/ids"
import type { ThreadState } from "../../src/core/ports"
import { FakeClock, FakeGateway } from "./fakes"
import type { CreateGate } from "./e2e-gateway"
import type { MockIdp } from "../auth/mock-idp"

const THREAD_STATES: readonly ThreadState[] = ["running", "idle", "inactive"]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function bodyRecord(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new ApiError("invalid_arguments", "body must be a JSON object")
  }
  return body
}

function controlRouter(target: {
  readonly clock: FakeClock
  readonly gateway: FakeGateway
  readonly createGate: CreateGate
  readonly agentDir: string
  readonly app: App
  readonly idp: MockIdp
}): Router {
  const router = new Router()
  const read = async (request: Request): Promise<Record<string, unknown>> => bodyRecord(await request.json())
  router.add({
    method: "POST",
    path: "/__test/identity",
    handle: async (request) => {
      const { sub, email, name } = await read(request)
      if (typeof sub !== "string" || sub.trim().length === 0) {
        throw new ApiError("invalid_arguments", "sub must be a non-empty string")
      }
      if (email !== undefined && typeof email !== "string") {
        throw new ApiError("invalid_arguments", "email must be a string")
      }
      if (name !== undefined && typeof name !== "string") {
        throw new ApiError("invalid_arguments", "name must be a string")
      }
      target.idp.identity = {
        sub,
        email: typeof email === "string" ? email : `${sub}@example.test`,
        email_verified: true,
        name: typeof name === "string" ? name : sub,
      }
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/stream/close",
    handle: () => {
      target.app.hub.closeAll()
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/create/pause",
    handle: () => {
      target.createGate.pause()
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/create/release",
    handle: () => {
      target.createGate.release()
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/clock/advance",
    handle: async (request) => {
      const { ms } = await read(request)
      if (typeof ms !== "number" || !Number.isSafeInteger(ms) || ms < 0) {
        throw new ApiError("invalid_arguments", "ms must be a non-negative integer")
      }
      target.clock.advance(ms)
      return json({ now: target.clock.now() })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/threads",
    handle: async (request) => {
      const { name, cwd, controls } = await read(request)
      if (controls !== undefined && (!Array.isArray(controls) || !controls.every((control) => typeof control === "string"))) {
        throw new ApiError("invalid_arguments", "controls must be an array of strings")
      }
      const thread = target.gateway.seedThread({
        ...(typeof name === "string" ? { name } : {}),
        ...(typeof cwd === "string" ? { cwd } : {}),
        ...(controls === undefined ? {} : { controls }),
      })
      return json({ thread }, 201)
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/threads/:thread/state",
    handle: async (request, _peer, params) => {
      const { state } = await read(request)
      const parsed = THREAD_STATES.find((candidate) => candidate === state)
      if (parsed === undefined) throw new ApiError("invalid_arguments", `state must be one of ${THREAD_STATES.join(", ")}`)
      target.gateway.setThreadState(threadId(params.thread ?? ""), parsed)
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/threads/:thread/controls",
    handle: async (request, _peer, params) => {
      const { controls } = await read(request)
      if (!Array.isArray(controls) || controls.some((control) => typeof control !== "string")) {
        throw new ApiError("invalid_arguments", "controls must be an array of strings")
      }
      target.gateway.setThreadControls(threadId(params.thread ?? ""), controls)
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/gateway/completion",
    handle: async (request) => {
      const { thread, status, detail } = await read(request)
      if (
        typeof thread !== "string"
        || (status !== "completed" && status !== "failed" && status !== "aborted" && status !== "idle")
        || (detail !== null && typeof detail !== "string")
      ) throw new ApiError("invalid_arguments", "completion requires thread, status and optional detail")
      target.gateway.setCompletionOutcome(threadId(thread), { status, detail })
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/fixtures/append",
    handle: async (request) => {
      const { path, line } = await read(request)
      if (typeof path !== "string" || typeof line !== "string") {
        throw new ApiError("invalid_arguments", "body must be {path, line}")
      }
      const file = resolve(target.agentDir, path)
      if (!file.startsWith(target.agentDir + sep)) throw new ApiError("invalid_arguments", "path must stay inside the fixture tree")
      await mkdir(dirname(file), { recursive: true })
      await appendFile(file, `${line}\n`)
      return new Response(null, { status: 204 })
    },
  })
  router.add({
    method: "POST",
    path: "/__test/fixtures/remove",
    handle: async (request) => {
      const { path } = await read(request)
      if (typeof path !== "string") throw new ApiError("invalid_arguments", "body must be {path}")
      const file = resolve(target.agentDir, path)
      if (!file.startsWith(target.agentDir + sep)) {
        throw new ApiError("invalid_arguments", "path must stay inside the fixture tree")
      }
      await rm(file, { force: true })
      return new Response(null, { status: 204 })
    },
  })
  return router
}

export function createE2eControlHandler(target: {
  readonly clock: FakeClock
  readonly gateway: FakeGateway
  readonly createGate: CreateGate
  readonly agentDir: string
  readonly app: App
  readonly idp: MockIdp
}): (request: Request) => Promise<Response> {
  const router = controlRouter(target)
  return async (request) => {
    try {
      const matched = router.match(request.method, new URL(request.url).pathname)
      if (matched === null) throw new ApiError("not_found", "unknown control route")
      return await matched.route.handle(request, "", matched.params)
    } catch (error) {
      const known = knownErrorResponse(error)
      if (known === null) throw error
      return known
    }
  }
}
