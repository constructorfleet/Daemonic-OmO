import type { Reader } from "../reader"
import { DEFAULT_LIMITS, type HardCapsConfig, type LimitsConfig } from "../types"

// omo itself refuses thread messages above 1 MiB, so config may lower the cap but never raise it.
// DEFAULT_LIMITS.threadMessageMaxBytes equals this ceiling.
const THREAD_MESSAGE_MAX_BYTES_CEILING = 1_048_576

export function readLimits(reader: Reader, raw: Record<string, unknown>, hardCaps: HardCapsConfig): LimitsConfig {
  const bridgeRestartBackoffInitialMs = reader.integer(
    "limits.bridgeRestartBackoffInitialMs",
    raw.bridgeRestartBackoffInitialMs,
    DEFAULT_LIMITS.bridgeRestartBackoffInitialMs,
    1,
  )
  const bridgeRestartBackoffMaxMs = reader.integer(
    "limits.bridgeRestartBackoffMaxMs",
    raw.bridgeRestartBackoffMaxMs,
    DEFAULT_LIMITS.bridgeRestartBackoffMaxMs,
    1,
  )
  if (bridgeRestartBackoffMaxMs < bridgeRestartBackoffInitialMs) {
    reader.issue("limits.bridgeRestartBackoffMaxMs", "must be greater than or equal to limits.bridgeRestartBackoffInitialMs")
  }
  return {
    sessionTtlMs: reader.integer("limits.sessionTtlMs", raw.sessionTtlMs, DEFAULT_LIMITS.sessionTtlMs),
    eventRetentionDays: reader.integer(
      "limits.eventRetentionDays",
      raw.eventRetentionDays,
      DEFAULT_LIMITS.eventRetentionDays,
    ),
    eventRetentionMinRows: reader.integer(
      "limits.eventRetentionMinRows",
      raw.eventRetentionMinRows,
      DEFAULT_LIMITS.eventRetentionMinRows,
      0,
    ),
    sseSubscriberMaxFrames: reader.integer(
      "limits.sseSubscriberMaxFrames",
      raw.sseSubscriberMaxFrames,
      DEFAULT_LIMITS.sseSubscriberMaxFrames,
    ),
    sseSubscriberMaxBytes: reader.integer(
      "limits.sseSubscriberMaxBytes",
      raw.sseSubscriberMaxBytes,
      DEFAULT_LIMITS.sseSubscriberMaxBytes,
    ),
    idempotencyTtlMs: reader.integer(
      "limits.idempotencyTtlMs",
      raw.idempotencyTtlMs,
      DEFAULT_LIMITS.idempotencyTtlMs,
    ),
    machineMaxRunning: reader.integer(
      "limits.machineMaxRunning",
      raw.machineMaxRunning,
      DEFAULT_LIMITS.machineMaxRunning,
    ),
    maxKeptWorktreesPerProject: reader.integer(
      "limits.maxKeptWorktreesPerProject",
      raw.maxKeptWorktreesPerProject,
      DEFAULT_LIMITS.maxKeptWorktreesPerProject,
    ),
    auditRetentionDays: reader.integer(
      "limits.auditRetentionDays",
      raw.auditRetentionDays,
      DEFAULT_LIMITS.auditRetentionDays,
    ),
    loopCheckTimeoutMs: reader.integer(
      "limits.loopCheckTimeoutMs",
      raw.loopCheckTimeoutMs,
      DEFAULT_LIMITS.loopCheckTimeoutMs,
      { max: hardCaps.loopCheckTimeoutMs, maxLabel: "hardCaps.loopCheckTimeoutMs" },
    ),
    observerActivePollMs: reader.integer(
      "limits.observerActivePollMs",
      raw.observerActivePollMs,
      DEFAULT_LIMITS.observerActivePollMs,
    ),
    observerIdlePollMs: reader.integer(
      "limits.observerIdlePollMs",
      raw.observerIdlePollMs,
      DEFAULT_LIMITS.observerIdlePollMs,
    ),
    observerMaxOpenDocs: reader.integer(
      "limits.observerMaxOpenDocs",
      raw.observerMaxOpenDocs,
      DEFAULT_LIMITS.observerMaxOpenDocs,
    ),
    observerIdleEvictMs: reader.integer(
      "limits.observerIdleEvictMs",
      raw.observerIdleEvictMs,
      DEFAULT_LIMITS.observerIdleEvictMs,
    ),
    observerMaxTurns: reader.integer(
      "limits.observerMaxTurns",
      raw.observerMaxTurns,
      DEFAULT_LIMITS.observerMaxTurns,
    ),
    observerMaxEventLines: reader.integer(
      "limits.observerMaxEventLines",
      raw.observerMaxEventLines,
      DEFAULT_LIMITS.observerMaxEventLines,
    ),
    observerMaxOlderTurns: reader.integer(
      "limits.observerMaxOlderTurns",
      raw.observerMaxOlderTurns,
      DEFAULT_LIMITS.observerMaxOlderTurns,
    ),
    observerPageMaxTurns: reader.integer(
      "limits.observerPageMaxTurns",
      raw.observerPageMaxTurns,
      DEFAULT_LIMITS.observerPageMaxTurns,
    ),
    observerImageCacheBytes: reader.integer(
      "limits.observerImageCacheBytes",
      raw.observerImageCacheBytes,
      DEFAULT_LIMITS.observerImageCacheBytes,
    ),
    dagRunMaxBytes: reader.integer(
      "limits.dagRunMaxBytes",
      raw.dagRunMaxBytes,
      DEFAULT_LIMITS.dagRunMaxBytes,
    ),
    threadMessageMaxBytes: reader.integer(
      "limits.threadMessageMaxBytes",
      raw.threadMessageMaxBytes,
      DEFAULT_LIMITS.threadMessageMaxBytes,
      { max: THREAD_MESSAGE_MAX_BYTES_CEILING, maxLabel: "the upstream omo 1 MiB thread message limit" },
    ),
    threadQueueTtlMs: reader.integer(
      "limits.threadQueueTtlMs",
      raw.threadQueueTtlMs,
      DEFAULT_LIMITS.threadQueueTtlMs,
    ),
    omoCommandTimeoutMs: reader.integer(
      "limits.omoCommandTimeoutMs",
      raw.omoCommandTimeoutMs,
      DEFAULT_LIMITS.omoCommandTimeoutMs,
    ),
    omoCommandStderrTailChars: reader.integer(
      "limits.omoCommandStderrTailChars",
      raw.omoCommandStderrTailChars,
      DEFAULT_LIMITS.omoCommandStderrTailChars,
    ),
    oidcProviderTimeoutMs: reader.integer(
      "limits.oidcProviderTimeoutMs",
      raw.oidcProviderTimeoutMs,
      DEFAULT_LIMITS.oidcProviderTimeoutMs,
      1,
    ),
    bridgeStderrTailChars: reader.integer(
      "limits.bridgeStderrTailChars",
      raw.bridgeStderrTailChars,
      DEFAULT_LIMITS.bridgeStderrTailChars,
      1,
    ),
    bridgeStopGraceMs: reader.integer(
      "limits.bridgeStopGraceMs",
      raw.bridgeStopGraceMs,
      DEFAULT_LIMITS.bridgeStopGraceMs,
      1,
    ),
    bridgeRestartBackoffInitialMs,
    bridgeRestartBackoffFactor: reader.integer(
      "limits.bridgeRestartBackoffFactor",
      raw.bridgeRestartBackoffFactor,
      DEFAULT_LIMITS.bridgeRestartBackoffFactor,
      2,
    ),
    bridgeRestartBackoffMaxMs,
    schedulerMaxTickIntervalMs: reader.integer(
      "limits.schedulerMaxTickIntervalMs",
      raw.schedulerMaxTickIntervalMs,
      DEFAULT_LIMITS.schedulerMaxTickIntervalMs,
      1,
    ),
    schedulerClockJumpMs: reader.integer(
      "limits.schedulerClockJumpMs",
      raw.schedulerClockJumpMs,
      DEFAULT_LIMITS.schedulerClockJumpMs,
      0,
    ),
    scheduleHorizonMs: reader.integer(
      "limits.scheduleHorizonMs",
      raw.scheduleHorizonMs,
      DEFAULT_LIMITS.scheduleHorizonMs,
      1,
    ),
    schedulePreviewMaxCount: reader.integer(
      "limits.schedulePreviewMaxCount",
      raw.schedulePreviewMaxCount,
      DEFAULT_LIMITS.schedulePreviewMaxCount,
      1,
    ),
    cliStartupTimeoutMs: reader.integer(
      "limits.cliStartupTimeoutMs",
      raw.cliStartupTimeoutMs,
      DEFAULT_LIMITS.cliStartupTimeoutMs,
      1,
    ),
    cliStartupPollIntervalMs: reader.integer(
      "limits.cliStartupPollIntervalMs",
      raw.cliStartupPollIntervalMs,
      DEFAULT_LIMITS.cliStartupPollIntervalMs,
      1,
    ),
    cliCommandTimeoutMs: reader.integer(
      "limits.cliCommandTimeoutMs",
      raw.cliCommandTimeoutMs,
      DEFAULT_LIMITS.cliCommandTimeoutMs,
      1,
    ),
    gitCommandTimeoutMs: reader.integer(
      "limits.gitCommandTimeoutMs",
      raw.gitCommandTimeoutMs,
      DEFAULT_LIMITS.gitCommandTimeoutMs,
      1,
    ),
  }
}
