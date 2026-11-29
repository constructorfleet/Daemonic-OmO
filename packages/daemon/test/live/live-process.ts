import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"

import { CONTRACT, omoChildEnv, parseJson } from "../contract/harness"

const execFileAsync = promisify(execFile)
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const SDK_CHILD = join(REPO_ROOT, "packages/daemon/test/contract/sdk-child.ts")

export const BUN_SHIM = join(REPO_ROOT, "scripts/bun")
export const DAEMON_CLI = join(REPO_ROOT, "packages/daemon/src/cli/main.ts")

export interface LiveCommand {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
  readonly json: unknown
}

interface CommandInvocation {
  readonly executable: string
  readonly args: readonly string[]
  readonly cwd: string
  readonly env: Readonly<Record<string, string>>
}

interface CommandResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export async function runCommand({ executable, args, cwd, env }: CommandInvocation): Promise<CommandResult> {
  try {
    const result = await execFileAsync(executable, [...args], {
      cwd,
      env: { ...env },
      encoding: "utf8",
      timeout: 120_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    return { exitCode: 0, stdout: result.stdout, stderr: result.stderr }
  } catch (error) {
    if (!(error instanceof Error)) throw error
    const exitCode = "code" in error && typeof error.code === "number" ? error.code : 1
    const stdout = "stdout" in error && typeof error.stdout === "string" ? error.stdout : ""
    const stderr = "stderr" in error && typeof error.stderr === "string" ? error.stderr : error.message
    return { exitCode, stdout, stderr }
  }
}

export async function mustCommand(invocation: CommandInvocation): Promise<void> {
  const result = await runCommand(invocation)
  if (result.exitCode !== 0) {
    throw new Error(`${invocation.executable} ${invocation.args.join(" ")} failed: ${result.stderr.slice(-1500)}`)
  }
}

export async function runOmo(project: string, agentDir: string, args: readonly string[]): Promise<LiveCommand> {
  const result = await runCommand({
    executable: CONTRACT.omoBin,
    args,
    cwd: project,
    env: omoChildEnv(agentDir),
  })
  return {
    ...result,
    json: parseJson(result.stdout.trim().split("\n").at(-1) ?? ""),
  }
}

export async function createThread(project: string, agentDir: string, name: string): Promise<string> {
  const result = await runCommand({
    executable: BUN_SHIM,
    args: [SDK_CHILD, JSON.stringify({
      pluginRoot: CONTRACT.pluginRoot,
      agentDir,
      cwd: project,
      calls: [{
        method: "create",
        args: { name, cwd: project, idempotency_key: `odm-live-${randomUUID()}` },
      }],
    })],
    cwd: project,
    env: omoChildEnv(agentDir),
  })
  if (result.exitCode !== 0) throw new Error(`live SDK create failed: ${result.stderr.slice(-1500)}`)
  const reply = parseJson(result.stdout.trim().split("\n").at(-1) ?? "")
  if (!isRecord(reply) || !Array.isArray(reply["results"]) || !isRecord(reply["results"][0]) ||
    typeof reply["results"][0]["thread"] !== "string") {
    throw new TypeError("live SDK create did not return a thread id")
  }
  return reply["results"][0]["thread"]
}

export async function closeThreads(
  project: string,
  agentDir: string,
  threads: readonly { readonly thread: string }[],
): Promise<void> {
  const result = await runCommand({
    executable: BUN_SHIM,
    args: [SDK_CHILD, JSON.stringify({
      pluginRoot: CONTRACT.pluginRoot,
      agentDir,
      cwd: project,
      calls: threads.map(({ thread }) => ({
        method: "close",
        args: { thread, force: true, all_scope: true },
      })),
    })],
    cwd: project,
    env: omoChildEnv(agentDir),
  })
  if (result.exitCode !== 0) throw new Error(`live thread cleanup failed: ${result.stderr.slice(-1500)}`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
