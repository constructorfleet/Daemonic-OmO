import type { MisfirePolicy, OverlapPolicy } from "../core/types"
import { DEFAULT_DAG_RUN_MAX_BYTES } from "@omo-daemonic/store"

export type Env = Readonly<Record<string, string | undefined>>

export interface ListenConfig {
  readonly host: string
  readonly port: number
}

export interface OidcAdminSubject {
  readonly issuer: string
  readonly sub: string
}

export interface OidcConfig {
  readonly issuer: string
  readonly clientId: string
  readonly clientSecretFile: string
  readonly scopes: readonly string[]
  readonly groupsClaim?: string
  readonly adminGroup?: string
  readonly adminSubjects: readonly OidcAdminSubject[]
  readonly redirectPath: string
}

export interface BootstrapAdminConfig {
  readonly oidcSub?: string
  readonly email?: string
  readonly agentDir: string
}

export interface UsersConfig {
  readonly defaultAgentDirRoot: string
  readonly allowSelfSignup: boolean
  readonly bootstrapAdmin: BootstrapAdminConfig
}

export interface DefaultsConfig {
  readonly maxRunning: number
  readonly maxRunningPerProject: number
  readonly loopMaxIterations: number
  readonly loopMaxWallMs: number
  readonly loopMaxConsecutiveFailures: number
  readonly loopCadenceMs: number
  readonly loopBackoffInitialMs: number
  readonly loopBackoffFactor: number
  readonly loopBackoffMaxMs: number
  readonly loopCarryForwardBytes: number
  readonly runTimeoutMs: number
  readonly overlap: OverlapPolicy
  readonly misfire: MisfirePolicy
  readonly misfireGraceMs: number
  readonly skipMisfireGraceMs: number
  readonly onceMisfireGraceMs: number
  readonly queueMax: number
  readonly queueMinExpiryMs: number
  readonly maxCatchup: number
  readonly readBytes: number
}

export interface HardCapsConfig {
  readonly maxRunning: number
  readonly maxRunningPerProject: number
  readonly loopMaxIterations: number
  readonly loopMaxWallMs: number
  readonly loopMaxConsecutiveFailures: number
  readonly loopCheckTimeoutMs: number
  readonly loopCadenceMs: number
  readonly loopBackoffMs: number
  readonly loopBackoffFactor: number
  readonly loopCarryForwardBytes: number
  readonly runTimeoutMs: number
  readonly readBytes: number
}

export interface LimitsConfig {
  readonly sessionTtlMs: number
  readonly eventRetentionDays: number
  readonly eventRetentionMinRows: number
  readonly sseSubscriberMaxFrames: number
  readonly sseSubscriberMaxBytes: number
  readonly idempotencyTtlMs: number
  readonly machineMaxRunning: number
  readonly maxKeptWorktreesPerProject: number
  readonly auditRetentionDays: number
  readonly loopCheckTimeoutMs: number
  readonly observerActivePollMs: number
  readonly observerIdlePollMs: number
  readonly observerMaxOpenDocs: number
  readonly observerIdleEvictMs: number
  readonly observerMaxTurns: number
  readonly observerMaxEventLines: number
  readonly observerMaxOlderTurns: number
  readonly observerPageMaxTurns: number
  readonly observerImageCacheBytes: number
  readonly dagRunMaxBytes: number
  readonly threadMessageMaxBytes: number
  readonly threadQueueTtlMs: number
  readonly omoCommandTimeoutMs: number
  readonly omoCommandStderrTailChars: number
  readonly oidcProviderTimeoutMs: number
  readonly bridgeStderrTailChars: number
  readonly bridgeStopGraceMs: number
  readonly bridgeRestartBackoffInitialMs: number
  readonly bridgeRestartBackoffFactor: number
  readonly bridgeRestartBackoffMaxMs: number
  readonly schedulerMaxTickIntervalMs: number
  readonly schedulerClockJumpMs: number
  readonly scheduleHorizonMs: number
  readonly schedulePreviewMaxCount: number
  readonly cliStartupTimeoutMs: number
  readonly cliStartupPollIntervalMs: number
  readonly cliCommandTimeoutMs: number
  readonly gitCommandTimeoutMs: number
}

export interface OmoConfig {
  readonly bin: string
  readonly pluginRoot: string
  /**
   * Daemon environment variable names forwarded to every omo child, such as a provider API key in a container
   * whose agent dirs have no `auth.json`. They reach every user's omo processes.
   */
  readonly passEnv?: readonly string[]
}

export interface Config {
  readonly listen: ListenConfig
  readonly publicUrl: string
  readonly trustedHosts: readonly string[]
  readonly oidc?: OidcConfig
  readonly trustedProxies: readonly string[]
  readonly users: UsersConfig
  readonly defaults: DefaultsConfig
  readonly hardCaps: HardCapsConfig
  readonly limits: LimitsConfig
  readonly omo: OmoConfig
}

export const DEFAULT_HOME_DIR_NAME = ".omo-daemonic"
export const CONFIG_FILE_NAME = "config.jsonc"

export const DEFAULT_LISTEN: ListenConfig = { host: "127.0.0.1", port: 8787 }
export const DEFAULT_PUBLIC_URL = "http://127.0.0.1:8787"
export const DEFAULT_SCOPES: readonly string[] = ["openid", "profile", "email"]
export const DEFAULT_REDIRECT_PATH = "/auth/callback"
export const DEFAULT_AGENT_DIR_ROOT = "~/.omo-daemonic/agents"
export const DEFAULT_BOOTSTRAP_AGENT_DIR = "~/.omo/agent"
export const READ_BYTES_FLOOR = 65_536

export const DEFAULT_DEFAULTS: DefaultsConfig = {
  maxRunning: 3,
  maxRunningPerProject: 1,
  loopMaxIterations: 10,
  loopMaxWallMs: 14_400_000,
  loopMaxConsecutiveFailures: 3,
  loopCadenceMs: 0,
  loopBackoffInitialMs: 1_000,
  loopBackoffFactor: 2,
  loopBackoffMaxMs: 60_000,
  loopCarryForwardBytes: 8_192,
  runTimeoutMs: 7_200_000,
  overlap: "skip",
  misfire: "fire_once",
  misfireGraceMs: 3_600_000,
  skipMisfireGraceMs: 60_000,
  onceMisfireGraceMs: 86_400_000,
  queueMax: 1,
  queueMinExpiryMs: 3_600_000,
  maxCatchup: 50,
  readBytes: 4_194_304,
}

export const DEFAULT_HARD_CAPS: HardCapsConfig = {
  maxRunning: 32,
  maxRunningPerProject: 16,
  loopMaxIterations: 100,
  loopMaxWallMs: 172_800_000,
  loopMaxConsecutiveFailures: 100,
  loopCheckTimeoutMs: 7_200_000,
  loopCadenceMs: 172_800_000,
  loopBackoffMs: 172_800_000,
  loopBackoffFactor: 100,
  loopCarryForwardBytes: 65_536,
  runTimeoutMs: 86_400_000,
  readBytes: 67_108_864,
}

export const DEFAULT_LIMITS: LimitsConfig = {
  sessionTtlMs: 43_200_000,
  eventRetentionDays: 30,
  eventRetentionMinRows: 100_000,
  sseSubscriberMaxFrames: 5_000,
  sseSubscriberMaxBytes: 8_388_608,
  idempotencyTtlMs: 86_400_000,
  machineMaxRunning: 8,
  maxKeptWorktreesPerProject: 50,
  auditRetentionDays: 180,
  loopCheckTimeoutMs: 600_000,
  observerActivePollMs: 1_000,
  observerIdlePollMs: 10_000,
  observerMaxOpenDocs: 32,
  observerIdleEvictMs: 300_000,
  observerMaxTurns: 500,
  observerMaxEventLines: 10_000,
  observerMaxOlderTurns: 5_000,
  observerPageMaxTurns: 500,
  observerImageCacheBytes: 67_108_864,
  dagRunMaxBytes: DEFAULT_DAG_RUN_MAX_BYTES,
  threadMessageMaxBytes: 1_048_576,
  threadQueueTtlMs: 86_400_000,
  omoCommandTimeoutMs: 120_000,
  omoCommandStderrTailChars: 500,
  oidcProviderTimeoutMs: 120_000,
  bridgeStderrTailChars: 8_192,
  bridgeStopGraceMs: 10_000,
  bridgeRestartBackoffInitialMs: 500,
  bridgeRestartBackoffFactor: 2,
  bridgeRestartBackoffMaxMs: 30_000,
  schedulerMaxTickIntervalMs: 30_000,
  schedulerClockJumpMs: 5_000,
  scheduleHorizonMs: 157_680_000_000,
  schedulePreviewMaxCount: 1_000,
  cliStartupTimeoutMs: 300_000,
  cliStartupPollIntervalMs: 500,
  cliCommandTimeoutMs: 120_000,
  gitCommandTimeoutMs: 300_000,
}
