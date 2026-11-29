import { expect, test } from "@playwright/test"
import { rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  captureCurrentPage,
  captureResponsiveThemes,
  createGitProject,
  launchRun,
  projectDetails,
  readRun,
  record,
  registerProject,
  seedSessionRootTask,
  seedRunTranscript,
  signIn,
  startRunE2eServer,
} from "./run-e2e-helpers"

const E2E_DIR = fileURLToPath(new URL(".", import.meta.url))
const EVIDENCE = resolve(E2E_DIR, "../../../.omo/evidence")

test.describe("kill switch", () => {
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

  test("runs hold, refuse, release, and expose every audit action", async ({ page, browser }) => {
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
      await registerProject(page, cwd, "todo23-kill-switch-project")
      const projectInfo = await projectDetails(page, origin, "todo23-kill-switch-project")
      const project = projectInfo.id

      const firstId = await launchRun(page, "First run to exercise thread controls.")
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`))
        .toContainText("active", { timeout: 10_000 })
      const firstRun = await readRun(page, origin, firstId)
      const threadId = firstRun["threadId"]
      const sessionId = firstRun["sessionId"]
      if (typeof threadId !== "string" || typeof sessionId !== "string") {
        throw new TypeError("first run thread and session ids are missing")
      }
      await seedRunTranscript(page, origin, {
        cwd,
        projectName: "todo23-kill-switch-project",
        sessionId,
        transcript: "Kill-switch audit transcript.",
      })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: projectInfo.stateDir,
        taskId: "qa-kill-switch-root",
        rootSessionId: sessionId,
      })
      const controls = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/controls`, {
        data: { controls: ["send", "interrupt", "close", "set_model"] },
      })
      expect(controls.status()).toBe(204)
      const running = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/state`, {
        data: { state: "running" },
      })
      expect(running.status()).toBe(204)

      await page.goto(`${origin}/sessions?project=${encodeURIComponent(project)}&session=${encodeURIComponent(sessionId)}&thread=${encodeURIComponent(threadId)}`)
      await expect(page.getByRole("heading", { name: "Thread controls" })).toBeVisible()
      await page.getByLabel("Delivery mode").selectOption("steer")
      await page.getByLabel("Message").fill("Create a visible thread.send audit action.")
      await page.getByRole("button", { name: "Send message" }).click()
      await expect(page.getByRole("region", { name: "Thread controls" }).getByRole("status"))
        .toContainText("Message accepted")

      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`).getByRole("button", { name: "Details" }).click()
      await page.getByRole("button", { name: "Cancel run" }).click()
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstId}"]`))
        .toContainText("cancelled", { timeout: 10_000 })

      await page.goto(`${origin}/projects`)
      await expect(page.getByRole("button", { name: "Edit settings for todo23-kill-switch-project", exact: true })).toBeVisible()
      const secondId = await launchRun(page, "Second run for the kill switch.")
      await page.goto(`${origin}/projects`)
      await expect(page.getByRole("button", { name: "Edit settings for todo23-kill-switch-project", exact: true })).toBeVisible()
      const thirdId = await launchRun(page, "Third run for the kill switch.")
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`))
        .toContainText("active", { timeout: 10_000 })
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${thirdId}"]`))
        .toContainText("active", { timeout: 10_000 })
      await page.getByRole("button", { name: "Kill switch" }).click()
      const confirmation = page.getByRole("alertdialog", { name: "Stop your runs?" })
      await expect(confirmation).toContainText(secondId)
      await expect(confirmation).toContainText(thirdId)
      await expect(confirmation.getByRole("button", { name: "Cancel" })).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(confirmation).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Kill switch" })).toBeFocused()
      await page.getByRole("button", { name: "Kill switch" }).click()
      await captureCurrentPage(page, "task-23-omo-daemonic-kill-switch-confirmation")
      await confirmation.getByRole("button", { name: "Stop runs" }).click()
      await expect(page.getByTestId("spawn-hold-banner")).toBeVisible()
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`))
        .toContainText("cancelled", { timeout: 10_000 })
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${thirdId}"]`))
        .toContainText("cancelled", { timeout: 10_000 })
      await captureCurrentPage(page, "task-23-omo-daemonic-spawn-hold")
      await page.locator(`[data-testid="run-row"][data-run-id="${secondId}"]`)
        .getByRole("button", { name: "Details" }).click()
      await expect(page.getByRole("button", { name: "Retry run" })).toHaveCount(0)
      await page.goto(`${origin}/projects`)
      await expect(page.getByRole("button", { name: "Edit settings for todo23-kill-switch-project", exact: true })).toBeVisible()
      await expect(page.getByRole("button", { name: "New agent", exact: true })).toBeDisabled()

      const identity = record(await (await page.request.get(`${origin}/api/v1/me`)).json())
      if (typeof identity["csrfToken"] !== "string") throw new TypeError("CSRF token is missing")
      const refused = await page.request.post(`${origin}/api/v1/projects/${encodeURIComponent(project)}/runs`, {
        headers: { Origin: origin, "X-CSRF-Token": identity["csrfToken"], "Idempotency-Key": crypto.randomUUID() },
        data: { prompt: "Must be refused during the spawn hold." },
      })
      expect(refused.status()).toBe(409)
      await captureCurrentPage(page, "task-23-omo-daemonic-spawn-refused")

      await page.getByTestId("kill-switch-release").click()
      await expect(page.getByTestId("spawn-hold-banner")).toHaveCount(0)
      await expect(page.getByRole("button", { name: "New agent", exact: true })).toBeEnabled()
      await captureCurrentPage(page, "task-23-omo-daemonic-spawn-release")
      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await captureResponsiveThemes(browser, origin, "/runs", join(EVIDENCE, "task-23-omo-daemonic-runs"))
      await page.getByRole("link", { name: "Audit", exact: true }).click()
      await expect(page.getByTestId("audit-row").first()).toBeVisible({ timeout: 10_000 })
      for (const action of ["run.spawn", "run.cancel", "thread.send", "kill_switch.engage", "kill_switch.release"]) {
        await expect(page.getByRole("heading", { name: action, exact: true }).first()).toBeVisible()
      }
      await captureResponsiveThemes(browser, origin, "/audit", join(EVIDENCE, "task-23-omo-daemonic-audit"))
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })
})
