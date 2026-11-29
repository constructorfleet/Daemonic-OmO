import type { Database } from "bun:sqlite"
import { loadConfig, systemRng } from "../config"
import { openDb } from "../db/db"
import { migrate } from "../db/migrations"
import { DEFAULT_LIMITS } from "../config/types"

export class CliError extends Error {
  readonly name = "CliError"
}

export async function external(
  args: readonly string[],
  timeoutMs = DEFAULT_LIMITS.cliCommandTimeoutMs,
): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
  const child = Bun.spawn([...args], {
    env: process.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { code, stdout, stderr }
}

export function requireSuccess(
  result: { readonly code: number; readonly stdout: string; readonly stderr: string },
  command: string,
): string {
  if (result.code !== 0) throw new CliError(`${command} exited ${result.code}: ${result.stderr.trim()}`)
  return result.stdout
}

export async function readConfig() {
  return loadConfig({ rng: systemRng() })
}

export async function openDatabase(path: string): Promise<Database> {
  const db = openDb(path)
  try {
    migrate(db)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}
