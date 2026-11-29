import { existsSync } from "node:fs"
import { cp, mkdtemp, readFile, readdir, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative, resolve, sep } from "node:path"
import { describe, expect, test } from "bun:test"

const repository = resolve(import.meta.dir, "../../../..")
const omittedDirectories = new Set([".git", ".omo", "node_modules", "dist", "coverage", "playwright-report", "test-results"])

type CommandResult = {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

async function temporaryWorkspace(): Promise<{ readonly path: string; readonly remove: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), "omo-daemonic-readme-workspace-"))
  const path = join(root, "repo")
  try {
    await cp(repository, path, {
      recursive: true,
      filter: (source) => {
        const relativePath = relative(repository, source)
        if (relativePath.length === 0) return true
        const segments = relativePath.split(sep)
        return !segments.some((segment) => omittedDirectories.has(segment) || segment.startsWith(".env")) &&
          !relativePath.endsWith(".tsbuildinfo")
      },
    })
    await symlink(join(repository, "node_modules"), join(path, "node_modules"), "dir")
    for (const entry of await readdir(join(repository, "packages"), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const source = join(repository, "packages", entry.name, "node_modules")
      if (existsSync(source)) await symlink(source, join(path, "packages", entry.name, "node_modules"), "dir")
    }
    return { path, remove: () => rm(root, { recursive: true, force: true }) }
  } catch (error) {
    await rm(root, { recursive: true, force: true })
    throw error
  }
}

async function run(command: string, home: string, cwd: string): Promise<CommandResult> {
  const child = Bun.spawn(["/bin/sh", "-c", command], {
    cwd,
    env: { ...process.env, OMO_DAEMONIC_HOME: home },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 180_000,
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}

async function verifyReadme(readme: string, home: string): Promise<void> {
  const blocks = [...readme.matchAll(/<!-- verify -->\s*```sh\r?\n([\s\S]*?)\r?\n```/g)]
    .map((match) => match[1]?.trim() ?? "")
  if (blocks.length === 0) throw new Error("README has no verified shell blocks")

  const workspace = await temporaryWorkspace()
  try {
    let generatedRoutes: string | undefined
    for (const block of blocks) {
      const result = await run(block, home, workspace.path)
      if (result.exitCode !== 0) throw new Error(`README command failed: ${block}\n${result.stderr}`)
      if (block.includes("scripts/daemon-routes.ts")) generatedRoutes = result.stdout.trim()
    }
    if (generatedRoutes === undefined) throw new Error("README verify blocks omit the route generator")

    const routeBlock = /<!-- GENERATED API ROUTES: BEGIN -->\s*([\s\S]*?)\s*<!-- GENERATED API ROUTES: END -->/
      .exec(readme)?.[1]
    if (routeBlock?.trim() !== generatedRoutes) throw new Error("README route table is stale")
  } finally {
    await workspace.remove()
  }
}

describe("README command evidence", () => {
  test("verified shell blocks run in a temporary daemon home and the route table matches Router", async () => {
    const readme = await readFile(join(repository, "README.md"), "utf8")
    const home = await mkdtemp(join(tmpdir(), "omo-daemonic-readme-"))
    try {
      await verifyReadme(readme, home)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }, 180_000)

  test("a broken verified command makes the README check fail", async () => {
    const readme = await readFile(join(repository, "README.md"), "utf8")
    const brokenReadme = readme.replace("./scripts/bun --version", "./scripts/bun --version && exit 17")
    expect(brokenReadme).not.toBe(readme)

    const home = await mkdtemp(join(tmpdir(), "omo-daemonic-readme-broken-"))
    try {
      await expect(verifyReadme(brokenReadme, home)).rejects.toThrow("README command failed")
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }, 30_000)
})
