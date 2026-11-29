import type { Clock } from "../core/ports"
import { HealthRequestError } from "../health"

export interface ReadinessOptions {
  readonly check: () => Promise<boolean>
  readonly clock: Clock
  readonly timeoutMs: number
  readonly pollIntervalMs: number
}

export class StartupReadinessError extends Error {
  readonly name = "StartupReadinessError"

  constructor(readonly timeoutMs: number) {
    super(`daemon did not become ready within ${timeoutMs} ms`)
  }
}

export async function waitForReady(options: ReadinessOptions): Promise<void> {
  const deadline = options.clock.now() + options.timeoutMs
  for (;;) {
    try {
      if (await options.check()) return
    } catch (error) {
      if (!(error instanceof HealthRequestError)) throw error
    }
    const remainingMs = deadline - options.clock.now()
    if (remainingMs <= 0) throw new StartupReadinessError(options.timeoutMs)
    await new Promise<void>((resolve) => {
      options.clock.setTimer(
        options.clock.now() + Math.min(remainingMs, options.pollIntervalMs),
        resolve,
      )
    })
  }
}
