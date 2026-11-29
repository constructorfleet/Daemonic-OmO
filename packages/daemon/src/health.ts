import { request } from "node:http"
import type { LoadedConfig } from "./config"

export interface HealthResponse {
  readonly status: number
  readonly body: string
}

export class HealthRequestError extends Error {
  readonly name = "HealthRequestError"

  constructor(cause: Error) {
    super(`health request failed: ${cause.message}`, { cause })
  }
}

export function readHealth(
  loaded: LoadedConfig,
  timeoutMs: number = loaded.config.limits.omoCommandTimeoutMs,
): Promise<HealthResponse> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: "127.0.0.1",
      port: loaded.config.listen.port,
      path: "/api/v1/health",
      method: "GET",
      headers: { authorization: `Bearer ${loaded.secrets.breakglassToken}` },
    }, (res) => {
      let body = ""
      res.setEncoding("utf8")
      res.on("data", (chunk: string) => { body += chunk })
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error("health request timed out")))
    req.on("error", (error: Error) => reject(new HealthRequestError(error)))
    req.end()
  })
}
