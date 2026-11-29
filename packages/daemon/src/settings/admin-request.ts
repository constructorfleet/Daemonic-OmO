import { ApiError } from "../api/errors"
import { USER_ROLES } from "../core/types"
import type { UserRole } from "../core/types"

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function record(body: unknown): Readonly<Record<string, unknown>> {
  if (!isRecord(body)) throw new ApiError("invalid_arguments", "body must be a JSON object")
  return body
}

export interface CreateUserInput {
  readonly issuer: string
  readonly sub: string
  readonly email?: string
  readonly agentDir?: string
}

export function parseCreateUser(body: unknown): CreateUserInput {
  const input = record(body)
  const allowed = ["issuer", "sub", "email", "agentDir"]
  const unknown = Object.keys(input).find((key) => !allowed.includes(key))
  if (unknown !== undefined) throw new ApiError("invalid_arguments", `unknown user field: ${unknown}`, { field: unknown })
  const issuer = input.issuer
  const sub = input.sub
  if (typeof issuer !== "string" || issuer.trim().length === 0) {
    throw new ApiError("invalid_arguments", "issuer must be a valid URL", { field: "issuer" })
  }
  try {
    new URL(issuer)
  } catch (error) {
    if (error instanceof TypeError) throw new ApiError("invalid_arguments", "issuer must be a valid URL", { field: "issuer" })
    throw error
  }
  if (typeof sub !== "string" || sub.trim().length === 0) {
    throw new ApiError("invalid_arguments", "sub must be a non-empty string", { field: "sub" })
  }
  const email = input.email
  if (email !== undefined && typeof email !== "string") {
    throw new ApiError("invalid_arguments", "email must be a string", { field: "email" })
  }
  const agentDir = input.agentDir
  if (agentDir !== undefined && (typeof agentDir !== "string" || agentDir.trim().length === 0)) {
    throw new ApiError("invalid_arguments", "agentDir must be a non-empty path", { field: "agentDir" })
  }
  return {
    issuer,
    sub,
    ...(typeof email === "string" ? { email } : {}),
    ...(typeof agentDir === "string" ? { agentDir } : {}),
  }
}

export interface PatchUserInput {
  readonly role?: UserRole
  readonly agentDir?: string
  readonly allowedRoots?: readonly string[]
}

export function parsePatchUser(body: unknown): PatchUserInput {
  const input = record(body)
  const allowed = ["role", "agentDir", "allowedRoots"]
  const unknown = Object.keys(input).find((key) => !allowed.includes(key))
  if (unknown !== undefined) throw new ApiError("invalid_arguments", `unknown user field: ${unknown}`, { field: unknown })
  const result: { role?: UserRole; agentDir?: string; allowedRoots?: readonly string[] } = {}
  if (input.role !== undefined) {
    const role = USER_ROLES.find((candidate) => candidate === input.role)
    if (role === undefined) throw new ApiError("invalid_arguments", `role must be one of ${USER_ROLES.join(", ")}`, { field: "role" })
    result.role = role
  }
  if (input.agentDir !== undefined) {
    if (typeof input.agentDir !== "string" || input.agentDir.trim().length === 0) {
      throw new ApiError("invalid_arguments", "agentDir must be a non-empty path", { field: "agentDir" })
    }
    result.agentDir = input.agentDir
  }
  if (input.allowedRoots !== undefined) {
    if (!Array.isArray(input.allowedRoots) || input.allowedRoots.some((root) => typeof root !== "string" || root.length === 0)) {
      throw new ApiError("invalid_arguments", "allowedRoots must be an array of non-empty paths", { field: "allowedRoots" })
    }
    result.allowedRoots = input.allowedRoots
  }
  if (Object.keys(result).length === 0) throw new ApiError("invalid_arguments", "nothing to update")
  return result
}
