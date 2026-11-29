import { field, memberHeaders, type Member } from "../api/harness"
import { isRecord } from "../auth/harness"
import type { E2eServer } from "../support/e2e-server"

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error("expected a JSON object")
  return value
}

export async function errorResponse(response: Response): Promise<{
  readonly code: string
  readonly message: string
  readonly details: unknown
}> {
  const error = record(field(await response.json(), "error"))
  if (typeof error["code"] !== "string" || typeof error["message"] !== "string") {
    throw new Error("response did not contain an API error")
  }
  return { code: error["code"], message: error["message"], details: error["details"] }
}

export function apiCall(
  target: E2eServer,
  who: Member,
  method: string,
  path: string,
  body?: unknown,
): Promise<Response> {
  const headers = memberHeaders(target, who, method === "GET" ? {} : { "Idempotency-Key": crypto.randomUUID() })
  return fetch(`${target.url}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}
