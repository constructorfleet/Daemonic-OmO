import { expect, test } from "@playwright/test"
import { mkdir, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  createGitProject,
  launchRun,
  projectDetails,
  readRun,
  record,
  registerProject,
  seedRunTranscript,
  seedSessionRootTask,
  signIn,
  startRunE2eServer,
} from "./run-e2e-helpers"

const E2E_DIR = fileURLToPath(new URL(".", import.meta.url))
const EVIDENCE = resolve(E2E_DIR, "../../../.omo/evidence")

test.describe("session navigation", () => {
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

  test("runs table transcript links stay with their session and matching thread", async ({ page }) => {
    const cwd = await createGitProject()
    try {
      const projectsLoaded = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.origin === origin && url.pathname === "/api/v1/projects"
          && response.request().method() === "GET" && response.ok()
      })
      await signIn(page, origin)
      await projectsLoaded
      await registerProject(page, cwd, "todo23-navigation-project")
      const project = await projectDetails(page, origin, "todo23-navigation-project")

      const firstRunId = await launchRun(page, "First root for session navigation.")
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${firstRunId}"]`))
        .toContainText("active", { timeout: 10_000 })
      const firstRun = await readRun(page, origin, firstRunId)
      const firstSessionId = firstRun["sessionId"]
      if (typeof firstSessionId !== "string") throw new TypeError("first run session id is missing")
      await seedRunTranscript(page, origin, {
        cwd,
        projectName: "todo23-navigation-project",
        sessionId: firstSessionId,
        transcript: "First root transcript marker.",
      })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: project.stateDir,
        taskId: "qa-first-root",
        rootSessionId: firstSessionId,
      })

      await page.getByRole("link", { name: "Projects", exact: true }).click()
      const secondRunId = await launchRun(page, "Second root for session navigation.")
      await expect(page.locator(`[data-testid="run-row"][data-run-id="${secondRunId}"]`))
        .toContainText("active", { timeout: 10_000 })
      const secondRun = await readRun(page, origin, secondRunId)
      const secondSessionId = secondRun["sessionId"]
      const threadId = secondRun["threadId"]
      if (typeof secondSessionId !== "string" || typeof threadId !== "string") {
        throw new TypeError("second run session and thread ids are missing")
      }
      await seedRunTranscript(page, origin, {
        cwd,
        projectName: "todo23-navigation-project",
        sessionId: secondSessionId,
        transcript: "Second root transcript marker.",
      })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: project.stateDir,
        taskId: "qa-second-root",
        rootSessionId: secondSessionId,
      })
      const controls = await page.request.post(`${origin}/__test/gateway/threads/${encodeURIComponent(threadId)}/controls`, {
        data: { controls: ["send", "interrupt", "close", "set_model"] },
      })
      expect(controls.status()).toBe(204)

      await page.getByRole("link", { name: "Runs", exact: true }).click()
      await page.locator(`[data-testid="run-row"][data-run-id="${secondRunId}"]`)
        .getByRole("link", { name: "Transcript" }).click()
      await expect(page).toHaveURL(`${origin}/sessions?project=${encodeURIComponent(project.id)}&session=${encodeURIComponent(secondSessionId)}&thread=${encodeURIComponent(threadId)}`)
      await expect(page.getByTestId("transcript-pane")).toContainText("assistant: Second root transcript marker.")
      await expect(page.getByText("assistant: Second root transcript marker.", { exact: true })).toHaveCount(1)
      await expect(page.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
      await expect(page.getByText(`Session ID ${secondSessionId}`, { exact: true })).toBeVisible()
      await expect(page.getByRole("heading", { name: "Thread controls" })).toBeVisible()

      await mkdir(EVIDENCE, { recursive: true })
      const controlsHeading = page.getByRole("heading", { name: "Thread controls" })
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme })
        for (const viewport of [
          { width: 1440, height: 900 },
          { width: 390, height: 844 },
          { width: 320, height: 844 },
        ] as const) {
          await page.setViewportSize(viewport)
          await controlsHeading.scrollIntoViewIfNeeded()
          await page.screenshot({
            path: join(EVIDENCE, `task-23-omo-daemonic-session-controls-detail-${colorScheme}-${viewport.width}.png`),
            fullPage: false,
          })
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme: "light" })

      const firstRoot = page.locator(".sessions-tree__main:not([aria-current='true'])")
      await expect(firstRoot).toBeVisible()
      await firstRoot.click()
      await expect(page.getByTestId("transcript-pane")).toContainText("assistant: First root transcript marker.")
      await expect(page.getByText(`Session ID ${firstSessionId}`, { exact: true })).toBeVisible()
      await expect(page.getByRole("heading", { name: "Thread controls" })).toBeVisible()
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  })

  test("runs-linked project changes select a root in the new project", async ({ page }) => {
    const sourceCwd = await createGitProject()
    let targetCwd: string | undefined
    try {
      targetCwd = await createGitProject()
      const projectsLoaded = page.waitForResponse((response) => {
        const url = new URL(response.url())
        return url.origin === origin && url.pathname === "/api/v1/projects"
          && response.request().method() === "GET" && response.ok()
      })
      await signIn(page, origin)
      await projectsLoaded
      const sourceName = `todo23-source-${crypto.randomUUID().slice(0, 8)}`
      const targetName = `todo23-target-${crypto.randomUUID().slice(0, 8)}`
      const identity = record(await (await page.request.get(`${origin}/api/v1/me`)).json())
      if (typeof identity["csrfToken"] !== "string") throw new TypeError("CSRF token is missing")
      const registeredSource = await page.request.post(`${origin}/api/v1/projects`, {
        headers: { Origin: origin, "X-CSRF-Token": identity["csrfToken"] },
        data: { cwd: sourceCwd, name: sourceName },
      })
      expect(registeredSource.status()).toBe(201)
      const source = await projectDetails(page, origin, sourceName)
      const sourceSessionId = "todo23-source-session"
      await seedRunTranscript(page, origin, {
        cwd: sourceCwd,
        projectName: sourceName,
        sessionId: sourceSessionId,
        transcript: "Source project transcript marker.",
      })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: source.stateDir,
        taskId: "qa-source-root",
        rootSessionId: sourceSessionId,
      })

      const registeredTarget = await page.request.post(`${origin}/api/v1/projects`, {
        headers: { Origin: origin, "X-CSRF-Token": identity["csrfToken"] },
        data: { cwd: targetCwd, name: targetName },
      })
      expect(registeredTarget.status()).toBe(201)
      const target = await projectDetails(page, origin, targetName)
      const targetSessionId = "todo23-target-session"
      await seedRunTranscript(page, origin, {
        cwd: targetCwd,
        projectName: targetName,
        sessionId: targetSessionId,
        transcript: "Target project transcript marker.",
      })
      await seedSessionRootTask(page, origin, {
        home,
        stateDir: target.stateDir,
        taskId: "qa-target-root",
        rootSessionId: targetSessionId,
      })

      await page.goto(`${origin}/sessions?project=${encodeURIComponent(target.id)}&session=${encodeURIComponent(targetSessionId)}`)
      await expect(page.getByTestId("transcript-pane")).toContainText("assistant: Target project transcript marker.")
      await page.getByLabel("Project").selectOption(source.id)

      const selectedRoot = page.locator(".sessions-tree__main[aria-current='true']")
      await expect(selectedRoot).toContainText(`Main ${sourceSessionId.slice(0, 12)}`)
      await expect(page.getByTestId("transcript-pane")).toContainText("assistant: Source project transcript marker.")
      await expect(page.getByText("assistant: Target project transcript marker.", { exact: true })).toHaveCount(0)
      await page.screenshot({ path: join(EVIDENCE, "task-23-omo-daemonic-project-switch.png") })
    } finally {
      await rm(sourceCwd, { recursive: true, force: true })
      if (targetCwd !== undefined) await rm(targetCwd, { recursive: true, force: true })
    }
  })
})
