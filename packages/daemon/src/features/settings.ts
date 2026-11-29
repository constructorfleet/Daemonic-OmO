import { chmod, mkdir } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { ApiError } from "../api/errors"
import { json, userRoute } from "../api/routes"
import type { FeatureContext } from "../api/context"
import { createAuthStore } from "../auth/store"
import { agentDirForSubject, createUserDirectory } from "../auth/users"
import { expandTilde } from "../config/paths"
import { parseUlid, ulid } from "../core/ids"
import { FsError } from "../core/ports"
import type { User, UserSettings } from "../core/types"
import { OmoCli } from "../omo/host"
import { parsePatchUser, parseCreateUser } from "../settings/admin-request"
import type { PatchUserInput } from "../settings/admin-request"
import { parseUserSettingsPatch } from "../settings/request"

function admin(user: User): void {
  if (user.role !== "admin") throw new ApiError("forbidden", "admin role required")
}

function ensureAdminRemains(ctx: FeatureContext, user: User, patch: PatchUserInput): void {
  if (user.role !== "admin" || patch.role !== "member") return
  const admins = ctx.repos.users.list().filter((candidate) => candidate.role === "admin")
  if (admins.length <= 1) {
    throw new ApiError("state_conflict", "cannot demote the last administrator", {
      userId: user.id,
      rule: "last_admin",
    })
  }
}

function effectiveSettings(user: User, ctx: FeatureContext): UserSettings {
  const defaults = ctx.config.defaults
  return {
    maxRunning: user.settings.maxRunning ?? defaults.maxRunning,
    maxRunningPerProject: user.settings.maxRunningPerProject ?? defaults.maxRunningPerProject,
    runTimeoutMs: user.settings.runTimeoutMs ?? defaults.runTimeoutMs,
    readBytes: user.settings.readBytes ?? defaults.readBytes,
    loopMaxIterations: user.settings.loopMaxIterations ?? defaults.loopMaxIterations,
    loopMaxWallMs: user.settings.loopMaxWallMs ?? defaults.loopMaxWallMs,
    loopMaxConsecutiveFailures: user.settings.loopMaxConsecutiveFailures ?? defaults.loopMaxConsecutiveFailures,
    loopCheckTimeoutMs: user.settings.loopCheckTimeoutMs ?? ctx.config.limits.loopCheckTimeoutMs,
    loopCadenceMs: user.settings.loopCadenceMs ?? defaults.loopCadenceMs,
    loopBackoffInitialMs: user.settings.loopBackoffInitialMs ?? defaults.loopBackoffInitialMs,
    loopBackoffFactor: user.settings.loopBackoffFactor ?? defaults.loopBackoffFactor,
    loopBackoffMaxMs: user.settings.loopBackoffMaxMs ?? defaults.loopBackoffMaxMs,
    loopCarryForwardBytes: user.settings.loopCarryForwardBytes ?? defaults.loopCarryForwardBytes,
    defaultOverlap: user.settings.defaultOverlap ?? defaults.overlap,
    defaultMisfire: user.settings.defaultMisfire ?? defaults.misfire,
    ...(user.settings.defaultModel === undefined ? {} : { defaultModel: user.settings.defaultModel }),
    ...(user.settings.defaultReasoning === undefined ? {} : { defaultReasoning: user.settings.defaultReasoning }),
    timezone: user.settings.timezone ?? "UTC",
  }
}

async function providersFor(user: User, ctx: FeatureContext): Promise<readonly { readonly provider: string; readonly ready: boolean }[]> {
  const authPath = join(user.agentDir, "auth.json")
  let file
  try {
    file = await ctx.fs.stat(authPath)
  } catch (error) {
    if (error instanceof FsError && error.code === "not_found") return []
    throw error
  }
  if (file.kind !== "file") return []
  const raw = new TextDecoder().decode(await ctx.fs.readFileRange(authPath, 0, file.size))
  let auth: unknown
  try {
    auth = JSON.parse(raw)
  } catch (error) {
    if (error instanceof SyntaxError) return []
    throw error
  }
  if (auth === null || typeof auth !== "object" || Array.isArray(auth)) return []
  const cli = new OmoCli({
    bin: ctx.config.omo.bin,
    agentDir: user.agentDir,
    baseEnv: ctx.env,
    passEnv: ctx.config.omo.passEnv,
    clock: ctx.clock,
    timeoutMs: ctx.config.limits.omoCommandTimeoutMs,
    stderrTailChars: ctx.config.limits.omoCommandStderrTailChars,
  })
  const providers: { provider: string; ready: boolean }[] = []
  for (const provider of Object.keys(auth)) {
    providers.push({ provider, ready: (await cli.authCheck(provider)).ok })
  }
  return providers
}

export function register(ctx: FeatureContext): void {
  ctx.addRoute(userRoute(ctx, {
    method: "GET",
    path: "/api/v1/me/settings",
    handle: ({ principal }) => json(effectiveSettings(principal.user, ctx)),
  }))

  ctx.addRoute(userRoute(ctx, {
    method: "PATCH",
    path: "/api/v1/me/settings",
    handle: ({ principal, body }) => {
      const patch = parseUserSettingsPatch(body, ctx.config.hardCaps)
      if (Object.keys(patch).length === 0) throw new ApiError("invalid_arguments", "nothing to update")
      const at = new Date(ctx.clock.now()).toISOString()
      const updated: User = {
        ...principal.user,
        settings: { ...principal.user.settings, ...patch },
        updatedAt: at,
      }
      ctx.repos.users.put(updated)
      ctx.repos.audit.put({
        id: ulid(ctx.rng, ctx.clock.now()),
        at,
        userId: principal.user.id,
        action: "user.settings.updated",
        entityKind: "user",
        entityId: principal.user.id,
        detail: { fields: Object.keys(patch) },
      })
      return json(effectiveSettings(updated, ctx))
    },
  }))

  ctx.addRoute(userRoute(ctx, {
    method: "GET",
    path: "/api/v1/admin/users",
    handle: async ({ principal }) => {
      admin(principal.user)
      const users = await Promise.all(ctx.repos.users.list().map(async (user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        agentDir: user.agentDir,
        allowedRoots: user.allowedRoots,
        lastLoginAt: user.lastLoginAt,
        providers: await providersFor(user, ctx),
      })))
      return json({ items: users })
    },
  }))

  ctx.addRoute(userRoute(ctx, {
    method: "POST",
    path: "/api/v1/admin/users",
    handle: async ({ principal, body }) => {
      admin(principal.user)
      const input = parseCreateUser(body)
      const home = ctx.env.HOME ?? homedir()
      const root = resolve(expandTilde(ctx.config.users.defaultAgentDirRoot, home))
      const existing = ctx.repos.users.findByOidc(input.issuer, input.sub)
      const agentDir = resolve(expandTilde(
        input.agentDir ?? existing?.agentDir ?? agentDirForSubject(root, input.sub),
        home,
      ))
      await mkdir(agentDir, { recursive: true, mode: 0o700 })
      await chmod(agentDir, 0o700)
      const user = createUserDirectory(ctx, createAuthStore(ctx.db)).provision({
        issuer: input.issuer,
        subject: input.sub,
        ...(input.email === undefined ? {} : { email: input.email }),
        agentDir,
      })
      ctx.repos.audit.put({
        id: ulid(ctx.rng, ctx.clock.now()),
        at: user.updatedAt,
        userId: principal.user.id,
        action: "user.provisioned",
        entityKind: "user",
        entityId: user.id,
        detail: { subject: user.oidcSub },
      })
      return json(user, 201)
    },
  }))

  ctx.addRoute(userRoute(ctx, {
    method: "PATCH",
    path: "/api/v1/admin/users/:id",
    handle: async ({ principal, params, body }) => {
      admin(principal.user)
      const id = parseUlid(params.id ?? "")
      const current = id === null ? null : ctx.repos.users.get(id)
      if (current === null) throw new ApiError("not_found", "user not found")
      const patch = parsePatchUser(body)
      ensureAdminRemains(ctx, current, patch)
      const agentDir = patch.agentDir === undefined
        ? current.agentDir
        : resolve(expandTilde(patch.agentDir, ctx.env.HOME ?? homedir()))
      if (agentDir !== current.agentDir) {
        await mkdir(agentDir, { recursive: true, mode: 0o700 })
        await chmod(agentDir, 0o700)
        ensureAdminRemains(ctx, current, patch)
      }
      const at = new Date(ctx.clock.now()).toISOString()
      const updated: User = {
        ...current,
        ...(patch.role === undefined ? {} : { role: patch.role }),
        agentDir,
        ...(patch.allowedRoots === undefined ? {} : { allowedRoots: patch.allowedRoots }),
        updatedAt: at,
      }
      ctx.repos.users.put(updated)
      ctx.repos.audit.put({
        id: ulid(ctx.rng, ctx.clock.now()),
        at,
        userId: principal.user.id,
        action: "user.updated",
        entityKind: "user",
        entityId: updated.id,
        detail: {
          fields: Object.keys(patch),
          ...(patch.role === undefined ? {} : { role: patch.role }),
          ...(patch.agentDir === undefined ? {} : { agentDir }),
          ...(patch.allowedRoots === undefined ? {} : { allowedRoots: patch.allowedRoots }),
        },
      })
      return json(updated)
    },
  }))
}
