import { createServer } from "node:http"
import { parseArgs } from "node:util"
import { threadId } from "../../daemon/src/core/ids.ts"
import { startE2eServer } from "../../daemon/test/support/e2e-server.ts"

function record(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("request body must be an object")
  const result = {}
  for (const key of Object.keys(value)) result[key] = Reflect.get(value, key)
  return result
}

async function requestBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return record(JSON.parse(Buffer.concat(chunks).toString("utf8")))
}

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    fixtures: { type: "string" },
    staticDir: { type: "string" },
  },
})
process.env["OMO_DAEMONIC_E2E"] = "1"
const server = await startE2eServer({
  ...(values.fixtures === undefined ? {} : { fixtures: values.fixtures }),
  ...(values.staticDir === undefined ? {} : { staticDir: values.staticDir }),
})
server.idp.identity = {
  sub: "e2e-admin",
  email: "e2e-admin@example.test",
  email_verified: true,
  name: "E2E Admin",
}
const control = createServer((request, response) => {
  void (async () => {
    try {
      if (request.method !== "POST") {
        response.writeHead(405).end()
        return
      }
      const body = await requestBody(request)
      const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname
      if (path === "/git/repositories") {
        if (typeof body["cwd"] !== "string") throw new TypeError("cwd must be a string")
        server.git.addRepo(body["cwd"])
        response.writeHead(204).end()
        return
      }
      if (path === "/clock/advance") {
        if (typeof body["ms"] !== "number" || !Number.isSafeInteger(body["ms"]) || body["ms"] < 0) {
          throw new TypeError("ms must be a non-negative integer")
        }
        server.clock.advance(body["ms"])
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ now: server.clock.now() }))
        return
      }
      if (path === "/gateway/complete") {
        if (typeof body["thread"] !== "string") throw new TypeError("thread must be a string")
        const id = threadId(body["thread"])
        server.gateway.setThreadState(id, "idle")
        server.gateway.setCompletionOutcome(id, { status: "completed", detail: null })
        response.writeHead(204).end()
        return
      }
      response.writeHead(404).end()
    } catch (error) {
      const message = error instanceof Error ? error.message : "control request failed"
      response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: message }))
    }
  })()
})
await new Promise((resolve, reject) => {
  control.once("error", reject)
  control.listen(0, "127.0.0.1", resolve)
})
const address = control.address()
if (address === null || typeof address === "string") throw new TypeError("control server has no TCP address")
console.log(JSON.stringify({
  ready: true,
  url: server.url,
  home: server.home,
  agentDir: server.agentDir,
  issuer: server.idp.issuer,
  wallNow: server.clock.now(),
  controlUrl: `http://127.0.0.1:${address.port}`,
}))
const stop = () => {
  control.close()
  void server.stop().then(() => process.exit(0), (error) => {
    console.error("Todo 24 E2E host cleanup failed", error)
    process.exit(1)
  })
}
process.once("SIGINT", stop)
process.once("SIGTERM", stop)
