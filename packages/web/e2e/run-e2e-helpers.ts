import { execFile, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { finished } from "node:stream/promises"
import { promisify } from "node:util"
import { fileURLToPath } from "node:url"
import type { Browser, Page } from "@playwright/test"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const execFileAsync = promisify(execFile)

type ServerInfo = {
  readonly url: string
  readonly home: string
  readonly issuer: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function parseServerInfo(line: string): ServerInfo {
  const value: unknown = JSON.parse(line)
  if (!isRecord(value) || typeof value["url"] !== "string" || typeof value["home"] !== "string" || typeof value["issuer"] !== "string") {
    throw new TypeError("e2e server did not print a ready record")
  }
  return { url: value["url"], home: value["home"], issuer: value["issuer"] }
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError("expected API object")
  return value
}

export async function readRun(page: Page, origin: string, runId: string): Promise<Record<string, unknown>> {
  const response = await page.request.get(`${origin}/api/v1/runs/${encodeURIComponent(runId)}`)
  if (response.status() !== 200) throw new Error(`run lookup failed with ${response.status()}`)
  return record(await response.json())
}

export async function projectDetails(
  page: Page,
  origin: string,
  name: string,
): Promise<{ readonly id: string; readonly stateDir: string }> {
  const response = await page.request.get(`${origin}/api/v1/projects`)
  const body = record(await response.json())
  if (!Array.isArray(body["items"])) throw new TypeError("project list response is invalid")
  const project = body["items"].find((item) => isRecord(item) && item["name"] === name)
  if (!isRecord(project) || typeof project["id"] !== "string" || typeof project["stateDir"] !== "string") {
    throw new TypeError("registered project details are missing")
  }
  return { id: project["id"], stateDir: project["stateDir"] }
}

export async function startRunE2eServer(): Promise<{ readonly info: ServerInfo; readonly close: () => Promise<void> }> {
  const root = resolve(E2E_DIR, "../../..")
  const script = resolve(E2E_DIR, "../../daemon/test/support/e2e-server.ts")
  const child = spawn(resolve(root, "scripts/bun"), [script, "--port", "0", "--staticDir", resolve(E2E_DIR, "../dist")], {
    cwd: root,
    env: { ...process.env, GIT_MASTER: "1", OMO_DAEMONIC_E2E: "1" },
    stdio: ["ignore", "pipe", "ignore"],
  })
  const stdout = child.stdout
  if (stdout === null) throw new Error("e2e daemon stdout was not piped")
  const outputClosed = finished(stdout)
  const lines = createInterface({ input: stdout })
  for await (const line of lines) {
    const info = parseServerInfo(line)
    return {
      info,
      close: async () => {
        if (child.exitCode !== null) return
        child.kill("SIGTERM")
        await outputClosed
      },
    }
  }
  throw new Error(`e2e daemon exited before ready with code ${child.exitCode}`)
}

export async function signIn(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/login`)
  await page.getByRole("link", { name: "Continue with your identity provider" }).click()
  await page.waitForURL((url) => url.origin === origin && url.pathname === "/")
  await page.goto(`${origin}/projects`)
}

export async function assertReflowsAt320(page: Page): Promise<void> {
  await page.setViewportSize({ width: 320, height: 844 })
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  if (width > 320) throw new RangeError(`page has horizontal overflow at 320 CSS pixels: ${width}`)
}

export async function assertReflowsAt768(page: Page): Promise<void> {
  await page.setViewportSize({ width: 768, height: 844 })
  const width = await page.evaluate(() => document.documentElement.scrollWidth)
  if (width > 768) throw new RangeError(`page has horizontal overflow at 768 CSS pixels: ${width}`)
}

export async function createGitProject(): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "todo23-project-"))
  try {
    await execFileAsync("git", ["-C", cwd, "init", "--quiet"], {
      cwd: resolve(E2E_DIR, "../../.."),
      env: { ...process.env, GIT_MASTER: "1" },
    })
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
  return cwd
}

export async function registerProject(page: Page, cwd: string, name: string): Promise<void> {
  await page.getByRole("button", { name: "Register project" }).first().click()
  await page.getByLabel("Project directory").fill(cwd)
  await page.getByLabel("Project name").fill(name)
  await page.getByRole("button", { name: "Register project" }).last().click()
  await page.getByRole("button", { name: `Edit settings for ${name}`, exact: true }).waitFor({ state: "visible" })
}

export async function seedRunTranscript(
  page: Page,
  origin: string,
  fixture: {
    readonly cwd: string
    readonly projectName: string
    readonly sessionId: string
    readonly transcript?: string
  },
): Promise<void> {
  const path = `sessions/--${fixture.projectName}--/2026-11-28T08-00-00-000Z_${fixture.sessionId}.jsonl`
  const lines = [
    JSON.stringify({ type: "session", version: 3, id: fixture.sessionId, cwd: fixture.cwd }),
    JSON.stringify({
      type: "message",
      id: "todo23-run-transcript",
      message: { role: "assistant", content: [{ type: "text", text: fixture.transcript ?? "Todo 23 run transcript is available." }] },
    }),
  ]
  for (const line of lines) {
    const response = await page.request.post(`${origin}/__test/fixtures/append`, { data: { path, line } })
    if (response.status() !== 204) throw new Error(`run transcript fixture append failed with ${response.status()}`)
  }
}

export async function seedSessionRootTask(
  page: Page,
  origin: string,
  fixture: {
    readonly home: string
    readonly stateDir: string
    readonly taskId: string
    readonly rootSessionId: string
  },
): Promise<void> {
  const path = relative(join(fixture.home, "agent"), join(fixture.stateDir, "tasks", `${fixture.taskId}.json`))
  const line = JSON.stringify({
    task_id: fixture.taskId,
    parent_session_id: fixture.rootSessionId,
    root_session_id: fixture.rootSessionId,
    status: "running",
    created_at: "2026-11-28T08:00:00.000Z",
    name: "Session navigation fixture",
  })
  const response = await page.request.post(`${origin}/__test/fixtures/append`, { data: { path, line } })
  if (response.status() !== 204) throw new Error(`session root task fixture append failed with ${response.status()}`)
}

export async function followRunLink(page: Page): Promise<string> {
  const link = page.getByRole("link", { name: "View run" })
  const href = await link.getAttribute("href")
  if (href === null) throw new TypeError("server-created run link is missing its destination")
  const id = new URL(href, page.url()).searchParams.get("run")
  if (id === null) throw new TypeError("server-created run link is missing its run id")
  await link.click()
  return id
}

export async function launchRun(page: Page, prompt: string): Promise<string> {
  await page.getByRole("button", { name: "New agent", exact: true }).click()
  await page.getByLabel("Prompt").fill(prompt)
  await page.getByRole("button", { name: "Start agent" }).click()
  await page.getByText("Run queued by the server.").waitFor({ state: "visible" })
  return followRunLink(page)
}

export async function captureResponsiveThemes(browser: Browser, origin: string, path: string, fileBase: string): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme })
    const page = await context.newPage()
    await signIn(page, origin)
    if (path === "/audit") await page.getByRole("link", { name: "Audit", exact: true }).click()
    if (path === "/runs") await page.getByRole("link", { name: "Runs", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: path === "/audit" ? "Audit" : "Runs" }).waitFor({ state: "visible" })
    await page.locator(path === "/audit" ? '[data-testid="audit-row"]' : '[data-testid="run-row"]').first().waitFor({ state: "visible" })
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.screenshot({ path: `${fileBase}-${colorScheme}-${viewport.width}.png`, fullPage: false })
      const scrolled = await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>(".workspace__content")
        if (window.innerWidth >= 768 && main !== null && main.scrollHeight > main.clientHeight) {
          main.scrollTop = main.scrollHeight
          return true
        }
        if (document.documentElement.scrollHeight > window.innerHeight) {
          window.scrollTo(0, document.documentElement.scrollHeight)
          return true
        }
        return false
      })
      if (scrolled) await page.screenshot({ path: `${fileBase}-${colorScheme}-${viewport.width}-end.png`, fullPage: false })
      if (path === "/runs" && viewport.width <= 390) {
        const row = page.locator('[data-testid="run-row"]').first()
        await row.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${fileBase}-${colorScheme}-${viewport.width}-rows.png`, fullPage: false })
        const table = page.getByRole("region", { name: "Run table" })
        await table.evaluate((element) => { element.scrollLeft = element.scrollWidth })
        await page.screenshot({ path: `${fileBase}-${colorScheme}-${viewport.width}-fields.png`, fullPage: false })
        await table.evaluate((element) => { element.scrollLeft = 0 })
      }
      await page.evaluate(() => {
        const main = document.querySelector<HTMLElement>(".workspace__content")
        if (window.innerWidth >= 768 && main !== null) main.scrollTop = 0
        else window.scrollTo(0, 0)
      })
    }
    await assertReflowsAt768(page)
    await assertReflowsAt320(page)
    await context.close()
  }
}

export async function captureCurrentPage(page: Page, fileBase: string): Promise<void> {
  const evidenceDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../../.omo/evidence")
  await mkdir(evidenceDir, { recursive: true })
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme })
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.screenshot({
        path: join(evidenceDir, `${fileBase}-${colorScheme}-${viewport.width}.png`),
        fullPage: false,
      })
    }
  }
  await assertReflowsAt768(page)
  await assertReflowsAt320(page)
  await page.emulateMedia({ colorScheme: "light" })
  await page.setViewportSize({ width: 1440, height: 900 })
}
