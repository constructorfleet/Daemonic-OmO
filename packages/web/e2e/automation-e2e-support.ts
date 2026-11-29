import { execFile, spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { finished } from "node:stream/promises"
import { promisify } from "node:util"
import { expect, type Page } from "@playwright/test"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const execFileAsync = promisify(execFile)

export type AutomationServerInfo = {
  readonly url: string
  readonly home: string
  readonly agentDir: string
  readonly controlUrl: string
  readonly wallNow: number
}

export type AutomationServer = AutomationServerInfo & {
  readonly stop: () => Promise<void>
  readonly addGitRepo: (cwd: string) => Promise<void>
  readonly advanceClock: (ms: number) => Promise<void>
  readonly completeThread: (thread: string) => Promise<void>
  readonly appendFixture: (path: string, line: string) => Promise<void>
}

function parseServerInfo(line: string): AutomationServerInfo {
  const value: unknown = JSON.parse(line)
  if (typeof value !== "object" || value === null ||
    !("url" in value) || typeof value.url !== "string" ||
    !("home" in value) || typeof value.home !== "string" ||
    !("agentDir" in value) || typeof value.agentDir !== "string" ||
    !("controlUrl" in value) || typeof value.controlUrl !== "string" ||
    !("wallNow" in value) || typeof value.wallNow !== "number") {
    throw new TypeError("Todo 24 E2E host did not print a ready record")
  }
  return { url: value.url, home: value.home, agentDir: value.agentDir, controlUrl: value.controlUrl, wallNow: value.wallNow }
}

export async function startAutomationServer(fixtures?: string): Promise<AutomationServer> {
  const root = resolve(E2E_DIR, "../../..")
  const child = spawn(resolve(root, "scripts/bun"), [
    resolve(E2E_DIR, "automation-e2e-host.mjs"),
    "--staticDir",
    resolve(E2E_DIR, "../dist"),
    ...(fixtures === undefined ? [] : ["--fixtures", fixtures]),
  ], {
    cwd: root,
    env: { ...process.env, GIT_MASTER: "1", OMO_DAEMONIC_E2E: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  })
  const stdout = child.stdout
  if (stdout === null) throw new Error("Todo 24 E2E host stdout was not piped")
  const lines = createInterface({ input: stdout })
  const outputClosed = finished(stdout)
  const first = await lines[Symbol.asyncIterator]().next()
  if (first.done) throw new Error(`Todo 24 E2E host exited before readiness with ${child.exitCode}`)
  const line = first.value
  const info = parseServerInfo(line)
  async function control(path: string, body: Readonly<Record<string, unknown>>): Promise<void> {
    const response = await fetch(`${info.controlUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`E2E control ${path} returned ${response.status}`)
  }
  async function appendFixture(path: string, line: string): Promise<void> {
    const response = await fetch(`${info.url}/__test/fixtures/append`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, line }),
    })
    if (response.status !== 204) throw new Error(`E2E fixture append returned ${response.status}`)
  }
  return {
    ...info,
    addGitRepo: (cwd) => control("/git/repositories", { cwd }),
    advanceClock: (ms) => control("/clock/advance", { ms }),
    completeThread: (thread) => control("/gateway/complete", { thread }),
    appendFixture,
    async stop() {
      if (child.exitCode !== null) return
      child.kill("SIGTERM")
      await outputClosed
      lines.close()
    },
  }
}

export async function createGitProject(server: AutomationServer): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "todo24-project-"))
  try {
    await execFileAsync("git", ["-C", cwd, "init", "--quiet"], {
      cwd: resolve(E2E_DIR, "../../.."),
      env: { ...process.env, GIT_MASTER: "1" },
    })
    const canonical = await realpath(cwd)
    await server.addGitRepo(canonical)
    return canonical
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
}

export async function signIn(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/login`)
  await page.getByRole("link", { name: "Continue with your identity provider" }).click()
  await page.waitForURL((url) => url.origin === origin && url.pathname === "/")
}

export async function registerProject(page: Page, origin: string, cwd: string): Promise<string> {
  const identityResponse = await page.request.get(`${origin}/api/v1/me`)
  const identity: unknown = await identityResponse.json()
  if (typeof identity !== "object" || identity === null || !("csrfToken" in identity) || typeof identity.csrfToken !== "string") {
    throw new TypeError("browser identity response is missing its CSRF token")
  }
  const response = await page.request.post(`${origin}/api/v1/projects`, {
    headers: {
      Origin: origin,
      "X-CSRF-Token": identity.csrfToken,
      "Idempotency-Key": crypto.randomUUID(),
    },
    data: { cwd, name: "Todo 24 project" },
  })
  if (response.status() !== 201) throw new Error(`project registration returned ${response.status()}`)
  const body: unknown = await response.json()
  if (typeof body !== "object" || body === null || !("id" in body) || typeof body.id !== "string") {
    throw new TypeError("registered project response is invalid")
  }
  return body.id
}

export async function registeredProjectStateDir(page: Page, origin: string, projectId: string): Promise<string> {
  const response = await page.request.get(`${origin}/api/v1/projects/${encodeURIComponent(projectId)}`)
  const value: unknown = await response.json()
  if (!response.ok() || typeof value !== "object" || value === null ||
    !("stateDir" in value) || typeof value.stateDir !== "string") {
    throw new TypeError("registered project response is missing its task state directory")
  }
  return value.stateDir
}

export async function seedGatewayThread(
  page: Page,
  origin: string,
  fixture: { readonly cwd: string; readonly name: string },
): Promise<string> {
  const response = await page.request.post(`${origin}/__test/gateway/threads`, { data: fixture })
  const value: unknown = await response.json()
  if (response.status() !== 201 || typeof value !== "object" || value === null ||
    !("thread" in value) || typeof value.thread !== "string") {
    throw new TypeError("Gateway fixture response is missing its thread ID")
  }
  return value.thread
}

export async function seedRootSession(
  server: AutomationServer,
  fixture: { readonly cwd: string; readonly stateDir: string; readonly thread: string; readonly transcript: string },
): Promise<void> {
  await server.appendFixture(relative(server.agentDir, join(fixture.stateDir, "tasks", `qa-${fixture.thread}.json`)), JSON.stringify({
    task_id: `qa-${fixture.thread}`,
    parent_session_id: fixture.thread,
    root_session_id: fixture.thread,
    status: "running",
    created_at: new Date(server.wallNow).toISOString(),
    started_at: new Date(server.wallNow + 1_000).toISOString(),
    name: `Root for ${fixture.thread}`,
  }))
  const sessionPath = `sessions/todo24/2026-11-28T00-00-00-000Z_${fixture.thread}.jsonl`
  await server.appendFixture(sessionPath, JSON.stringify({
    type: "session",
    version: 3,
    id: fixture.thread,
    cwd: fixture.cwd,
  }))
  await server.appendFixture(sessionPath, JSON.stringify({
    type: "message",
    id: `transcript-${fixture.thread}`,
    message: { role: "assistant", content: [{ type: "text", text: fixture.transcript }] },
  }))
}

export async function removeProject(cwd: string): Promise<void> {
  await rm(cwd, { recursive: true, force: true })
}

export type PageCapture = {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly theme: "light" | "dark"
  readonly evidenceDir: string
  readonly middle?: boolean
}

export async function assert320PixelReflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => {
    const overflowing = [...document.querySelectorAll<HTMLElement>("body *")]
      .flatMap((element) => {
        const { left, right, width } = element.getBoundingClientRect()
        return width > 0 && (left < 0 || right > 320)
          ? [`${element.tagName.toLowerCase()}.${element.className.toString()} [${left}, ${right}]`]
          : []
      })
    return {
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      overflowing,
    }
  })
  expect(page.viewportSize()?.width).toBe(320)
  expect(dimensions.document, dimensions.overflowing.join("\n")).toBeLessThanOrEqual(320)
  expect(dimensions.body, dimensions.overflowing.join("\n")).toBeLessThanOrEqual(320)
}

export async function capturePage(page: Page, capture: PageCapture): Promise<void> {
  await mkdir(capture.evidenceDir, { recursive: true })
  await page.emulateMedia({ colorScheme: capture.theme, reducedMotion: "reduce" })
  await page.setViewportSize({ width: capture.width, height: capture.height })
  await page.evaluate(() => {
    const owner = document.querySelector("main.workspace__content")
    if (owner instanceof HTMLElement && owner.scrollHeight > owner.clientHeight) owner.scrollTop = 0
    else window.scrollTo(0, 0)
  })
  await page.screenshot({ path: join(capture.evidenceDir, `${capture.name}-${capture.width}-${capture.theme}-top.png`) })
  if (capture.middle === true) {
    await page.evaluate(() => {
      const form = document.querySelector("form")
      if (!(form instanceof HTMLElement)) throw new TypeError("middle form capture requires a form")
      const owner = document.querySelector("main.workspace__content")
      if (owner instanceof HTMLElement && owner.scrollHeight > owner.clientHeight) {
        const formTop = form.getBoundingClientRect().top - owner.getBoundingClientRect().top
        owner.scrollTop += formTop + form.offsetHeight / 2 - owner.clientHeight / 2
      } else {
        window.scrollTo({
          top: window.scrollY + form.getBoundingClientRect().top + form.offsetHeight / 2 - window.innerHeight / 2,
        })
      }
    })
    await page.screenshot({ path: join(capture.evidenceDir, `${capture.name}-${capture.width}-${capture.theme}-middle.png`) })
  }
  await page.evaluate(() => {
    const owner = document.querySelector("main.workspace__content")
    if (owner instanceof HTMLElement && owner.scrollHeight > owner.clientHeight) owner.scrollTop = owner.scrollHeight
    else window.scrollTo(0, document.documentElement.scrollHeight)
  })
  await page.screenshot({ path: join(capture.evidenceDir, `${capture.name}-${capture.width}-${capture.theme}-end.png`) })
}
