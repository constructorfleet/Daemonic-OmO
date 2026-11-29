import { mkdir, open, readdir, stat } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { DEFAULT_LIMITS } from "../config/types"
import type { Clock, DirEntry, FileHandle, FileStat, Fs, Git, WorktreeAddArgs, WorktreeEntry } from "../core/ports"
import { FsError, GitError } from "../core/ports"

const GIT_ENVIRONMENT_KEYS = ["PATH", "HOME", "USER", "LANG", "TMPDIR"] as const

function gitEnvironment(): Readonly<Record<string, string>> {
  const env: Record<string, string> = {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  }
  for (const key of GIT_ENVIRONMENT_KEYS) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  return env
}

export class SystemClock implements Clock {
  #nextId = 0
  readonly #timers = new Map<number, ReturnType<typeof setTimeout>>()

  now(): number {
    return Date.now()
  }

  monotonicNow(): number {
    return performance.now()
  }

  setTimer(at: number, fn: () => void): { readonly id: number } {
    const id = ++this.#nextId
    const timer = setTimeout(() => {
      this.#timers.delete(id)
      fn()
    }, Math.max(0, at - this.now()))
    this.#timers.set(id, timer)
    return { id }
  }

  clearTimer(handle: { readonly id: number }): void {
    const timer = this.#timers.get(handle.id)
    if (timer === undefined) return
    clearTimeout(timer)
    this.#timers.delete(handle.id)
  }
}

function fsError(path: string, error: unknown): FsError {
  const code = error !== null && typeof error === "object" && "code" in error ? error.code : undefined
  const kind = code === "ENOENT" || code === "ENOTDIR" ? "not_found" :
    code === "EACCES" || code === "EPERM" ? "permission_denied" : "io"
  return new FsError(path, kind, { cause: error })
}

export class SystemFs implements Fs {
  async readFileRange(path: string, offset: number, length: number): Promise<Uint8Array> {
    const handle = await open(path, "r").catch((error: unknown) => { throw fsError(path, error) })
    try {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, offset)
      return buffer.subarray(0, bytesRead)
    } finally {
      await handle.close()
    }
  }

  async stat(path: string): Promise<FileStat> {
    const info = await stat(path).catch((error: unknown) => { throw fsError(path, error) })
    return {
      path,
      size: info.size,
      mtimeMs: info.mtimeMs,
      kind: info.isFile() ? "file" : info.isDirectory() ? "directory" : "other",
    }
  }

  async readdir(path: string): Promise<readonly DirEntry[]> {
    const entries = await readdir(path, { withFileTypes: true }).catch((error: unknown) => { throw fsError(path, error) })
    return entries.map((entry) => ({
      name: entry.name,
      kind: entry.isFile() ? "file" : entry.isDirectory() ? "directory" : "other",
    }))
  }

  async open(path: string): Promise<FileHandle> {
    const handle = await open(path, "r").catch((error: unknown) => { throw fsError(path, error) })
    return {
      read: async (buffer, offset, length, position) => (await handle.read(buffer, offset, length, position)).bytesRead,
      close: () => handle.close(),
    }
  }

  async watchHint(path: string): Promise<{ readonly dev: number; readonly ino: number; readonly size: number; readonly mtimeMs: number } | null> {
    try {
      const info = await stat(path)
      return { dev: info.dev, ino: info.ino, size: info.size, mtimeMs: info.mtimeMs }
    } catch (error) {
      if (!(error instanceof Error)) throw error
      const code = error !== null && typeof error === "object" && "code" in error ? error.code : undefined
      if (code === "ENOENT" || code === "ENOTDIR") return null
      throw fsError(path, error)
    }
  }
}

interface ProcessResult {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

async function execute(args: readonly string[], cwd: string, timeoutMs: number): Promise<ProcessResult> {
  const child = Bun.spawn([...args], {
    cwd,
    env: gitEnvironment(),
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

function worktreeEntries(output: string): readonly WorktreeEntry[] {
  return output.trim().split("\n\n").filter((block) => block.length > 0).map((block) => {
    const lines = block.split("\n")
    const values = new Map(lines.filter((line) => line.includes(" ")).map((line) => {
      const divider = line.indexOf(" ")
      return [line.slice(0, divider), line.slice(divider + 1)] as const
    }))
    const path = values.get("worktree") ?? ""
    const branch = values.get("branch")
    return {
      path,
      branch: branch === undefined ? null : branch.replace(/^refs\/heads\//, ""),
      head: values.get("HEAD") ?? null,
      bare: lines.includes("bare"),
    }
  })
}

export class SystemGit implements Git {
  constructor(readonly timeoutMs = DEFAULT_LIMITS.gitCommandTimeoutMs) {}

  async isRepo(path: string): Promise<boolean> {
    const result = await execute(["git", "rev-parse", "--is-inside-work-tree"], path, this.timeoutMs)
    return result.code === 0 && result.stdout.trim() === "true"
  }

  async worktreeAdd(args: WorktreeAddArgs): Promise<WorktreeEntry> {
    await mkdir(dirname(args.path), { recursive: true, mode: 0o700 })
    const result = await execute(
      ["git", "-C", args.repo, "worktree", "add", "-b", args.branch, args.path, args.base],
      dirname(args.repo),
      this.timeoutMs,
    )
    if (result.code !== 0) {
      throw new GitError(`git worktree add failed: ${basename(args.repo)}`, {
        args: ["worktree", "add"],
        exitCode: result.code,
        stderr: result.stderr,
      })
    }
    return { path: args.path, branch: args.branch, head: null, bare: false }
  }

  async worktreeList(repo: string): Promise<readonly WorktreeEntry[]> {
    const result = await execute(["git", "-C", repo, "worktree", "list", "--porcelain"], dirname(repo), this.timeoutMs)
    if (result.code !== 0) {
      throw new GitError(`git worktree list failed: ${basename(repo)}`, {
        args: ["worktree", "list"],
        exitCode: result.code,
        stderr: result.stderr,
      })
    }
    return worktreeEntries(result.stdout)
  }
}
