import { expect, test } from "@playwright/test"
import { mkdir, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  captureResponsiveThemes,
  captureCurrentPage,
  createGitProject,
  assertReflowsAt320,
  assertReflowsAt768,
  followRunLink,
  launchRun,
  projectDetails,
  readRun,
  record,
  registerProject,
  signIn,
  seedSessionRootTask,
  seedRunTranscript,
  startRunE2eServer,
} from "./run-e2e-helpers"

const TEST_DIR = fileURLToPath(new URL(".", import.meta.url))
const ROOT = resolve(TEST_DIR, "../../..")
const EVIDENCE = join(ROOT, ".omo/evidence")

async function screenshotLauncher(page: import("@playwright/test").Page): Promise<void> {
  await mkdir(EVIDENCE, { recursive: true })
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme })
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
      await page.setViewportSize(viewport)
      if (viewport.width === 320) {
        const heading = await page.locator("#new-agent-title").evaluate((element) => ({
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
        }))
        expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth)
      }
      await page.screenshot({
        path: join(EVIDENCE, `task-23-omo-daemonic-launcher-${colorScheme}-${viewport.width}.png`),
        fullPage: false,
      })
    }
  }
  await assertReflowsAt768(page)
  await assertReflowsAt320(page)
  await page.emulateMedia({ colorScheme: "light" })
  await page.setViewportSize({ width: 1440, height: 900 })
}

test.describe("runs", () => {
  let origin = ""
  let home = ""
  let closeServer: (() => Promise<void>) | undefined

  test.beforeAll(async () => {
    const server = await startRunE2eServer()
    origin = server.info.url
    home = server.info.home
    closeServer = server.close
  })

  test.afterAll(async () => {
    await closeServer?.()
  })

  test("runs launch, stream, control, cancel, stop, release, and audit", async ({ page, browser }) => {
    test.setTimeout(90_000)
    const cwd = await createGitProject()
    try {
      const projectsLoaded = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.origin === origin && url.pathname === "/api/v1/projects"
          && response.request().method() === "GET" && response.ok()
      })
      await signIn(page, origin)
      await projectsLoaded
      await registerProject(page, cwd, "todo23-project")
      const projectInfo = await projectDetails(page, origin, "todo23-project")
      const project = projectInfo.id

      await page.getByRole("button", { name: "New agent", exact: true }).click()
      const dialog = page.getByRole("dialog", { name: "New agent in todo23-project" })
      await expect(dialog.getByLabel("Prompt")).toBeFocused()
      await page.keyboard.press("Shift+Tab")
      await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused()
      await page.keyboard.press("Tab")
      await expect(dialog.getByLabel("Prompt")).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await expect(page.getByRole("button", { name: "New agent", exact: true })).toBeFocused()
      await page.getByRole("button", { name: "New agent", exact: true }).click()
      await expect(dialog.getByText("Permission mode: agent-dir default")).toBeVisible()
      await expect(dialog.getByLabel(/permission preset/i)).toHaveCount(0)
      await screenshotLauncher(page)
      const pausedCreate = await page.request.post(`${origin}/__test/gateway/create/pause`)
      expect(pausedCreate.status()).toBe(204)
      await page.getByLabel("Prompt").fill("First run for the Todo 23 acceptance check.")
      await page.getByRole("button", { name: "Start agent" }).click()
      await expect(page.getByText("Run queued by the server.")).toBeVisible()

      const firstId = await followRunLink(page)
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`)).toContainText("creating", { timeout: 10_000 })
      const releasedCreate = await page.request.post(`${origin}/__test/gateway/create/release`)
      expect(releasedCreate.status()).toBe(204)
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`)).toContainText("active", { timeout: 10_000 })
      const firstRun = await readRun(page, origin, firstId)
      const threadId = firstRun["threadId"]
      const sessionId = firstRun["sessionId"]
      if (typeof threadId !== "string" || typeof sessionId !== "string") throw new TypeError("active run thread and session ids are missing")
      await seedRunTranscript(page, origin, { cwd, projectName: "todo23-project", sessionId })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: projectInfo.stateDir,
        taskId: "qa-run-root",
        rootSessionId: sessionId,
      })
      const activeControls = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/controls`, {
        data: { controls: ["send", "interrupt", "close", "set_model"] },
      })
      expect(activeControls.status()).toBe(204)
      const runningThread = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/state`, {
        data: { state: "running" },
      })
      expect(runningThread.status()).toBe(204)

      await page.getByRole("button", { name: "Details" }).first().click()
      await page.getByRole("link", { name: "Open transcript" }).click()
      await expect(page).toHaveURL(`${origin}/sessions?project=${encodeURIComponent(project)}&session=${encodeURIComponent(sessionId)}&thread=${encodeURIComponent(threadId)}`)
      await expect(page.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
      await expect(page.getByText(`Session ID ${sessionId}`, { exact: true })).toBeVisible()
      await expect(page.getByTestId("transcript-pane")).toContainText("assistant: Todo 23 run transcript is available.")
      await expect(page.getByText("assistant: Todo 23 run transcript is available.", { exact: true })).toHaveCount(1)
      await expect(page.getByRole("heading", { name: "Thread controls" })).toBeVisible()
      await page.getByLabel("Delivery mode").selectOption("steer")
      await page.getByLabel("Message").fill("Steer the active run.")
      await page.getByRole("button", { name: "Send message" }).click()
      const controlsPanel = page.getByRole("region", { name: "Thread controls" })
      await expect(controlsPanel.getByRole("status")).toContainText("Message accepted")
      await page.getByRole("button", { name: "Close thread" }).click()
      const closeDialog = page.getByRole("alertdialog", { name: "Close this thread?" })
      await expect(closeDialog.getByRole("button", { name: "Cancel" })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(closeDialog).toHaveCount(0)
      const noControls = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/controls`, {
        data: { controls: [] },
      })
      expect(noControls.status()).toBe(204)
      await page.reload()
      await expect(page.getByRole("button", { name: "Interrupt: This thread does not support interrupt" })).toBeDisabled()
      await expect(page.getByRole("button", { name: "Close thread" })).toBeEnabled()
      await captureCurrentPage(page, "task-23-omo-daemonic-session-controls")

      const idleThread = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/state`, {
        data: { state: "idle" },
      })
      expect(idleThread.status()).toBe(204)
      const completed = await page.request.post(`${origin}/__test/gateway/completion`, {
        data: { thread: firstRun["threadId"], status: "completed", detail: null },
      })
      expect(completed.status()).toBe(204)
      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`)).toContainText("succeeded", { timeout: 10_000 })
      await page.getByLabel("Project").selectOption(project)
      await page.getByLabel("State").selectOption("kept")
      await page.getByLabel("Trigger").selectOption("ad-hoc")
      await expect(page.locator('[data-testid="run-row"]')).toHaveCount(1)
      await page.getByLabel("State").selectOption("")
      await page.getByLabel("Trigger").selectOption("")

      await page.getByRole("link", { name: "Projects", exact: true }).click()
      const failedId = await launchRun(page, "Failed run to exercise retry.")
      const failedRun = await readRun(page, origin, failedId)
      const failedThreadId = failedRun["threadId"]
      if (typeof failedThreadId !== "string") throw new TypeError("failed run thread id is missing")
      const idleFailedThread = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(failedThreadId)}/state`, {
        data: { state: "idle" },
      })
      expect(idleFailedThread.status()).toBe(204)
      const failed = await page.request.post(`${origin}/__test/gateway/completion`, {
        data: { thread: failedThreadId, status: "failed", detail: "test failure" },
      })
      expect(failed.status()).toBe(204)
      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${failedId}"]`)).toContainText("failed", { timeout: 10_000 })
      await page.locator(`[data-testid="run-row"][data-run-id="${failedId}"]`).getByRole("button", { name: "Details" }).click()
      await expect(page.getByTestId("run-detail")).toContainText("kept")
      await expect(page.getByRole("button", { name: "Retry run" })).toHaveCount(0)

      await page.goto(`${origin}/projects`)
      const secondId = await launchRun(page, "Second run to exercise cancellation.")
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`)).toContainText("active", { timeout: 10_000 })
      await page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`).getByRole("button", { name: "Details" }).click()
      await page.getByRole("button", { name: "Cancel run" }).click()
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`)).toContainText("cancelled", { timeout: 10_000 })
      await expect(page.getByRole("button", { name: "Cancel run" })).toHaveCount(0)
      const retryButton = page.getByRole("button", { name: "Retry run" })
      await expect(retryButton).toBeVisible()
      const retryResponsePromise = page.waitForResponse((response) =>
        response.url() === `${origin}/api/v1/runs/${encodeURIComponent(secondId)}/retry`
        && response.request().method() === "POST")
      await retryButton.click()
      const retryResponse = await retryResponsePromise
      expect(retryResponse.status()).toBe(201)
      const retriedRun = record(await retryResponse.json())
      if (typeof retriedRun["id"] !== "string") throw new TypeError("retry response run id is missing")
      expect(retriedRun["id"]).not.toBe(secondId)
      const retriedRow = page.locator(`[data-testid="run-row"][data-run-id="${retriedRun["id"]}"]`)
      await expect(retriedRow).toBeVisible({ timeout: 10_000 })
      await expect(retriedRow).toContainText(/queued|creating|active/)
      await retriedRow.getByRole("button", { name: "Details" }).click()
      await expect(page.getByTestId("run-detail")).toContainText("Second run to exercise cancellation.")
      await page.screenshot({
        path: join(EVIDENCE, "task-23-omo-daemonic-retry-success.png"),
        fullPage: false,
      })

      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await captureResponsiveThemes(browser, origin, "/runs", join(EVIDENCE, "task-23-omo-daemonic-runs"))
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })
})
