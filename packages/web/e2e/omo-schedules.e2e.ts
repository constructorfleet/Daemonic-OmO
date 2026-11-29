import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import {
  capturePage,
  assert320PixelReflow,
  createGitProject,
  registerProject,
  registeredProjectStateDir,
  removeProject,
  seedRootSession,
  signIn,
  startAutomationServer,
} from "./automation-e2e-support"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const EVIDENCE_DIR = resolve(E2E_DIR, "../../../.omo/evidence/task-24-after")
const VISUAL_POLISH_EVIDENCE_DIR = resolve(E2E_DIR, "../../../.omo/evidence/task-24-visual-polish-after")
const FIXTURES = resolve(E2E_DIR, "fixtures/agent")

test("omo-schedules marks a stale runner and shows the manual command when cancel fails", async ({ browser }) => {
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const stub = join(server.home, "omo", "bin", "omo")
  await mkdir(dirname(stub), { recursive: true })
  await writeFile(stub, "#!/bin/sh\nprintf 'cancel failed\\n' >&2\nexit 1\n", { mode: 0o755 })
  await chmod(stub, 0o755)
  const runner = join(server.agentDir, "schedule", "runners", "123456.json")
  await mkdir(dirname(runner), { recursive: true })
  await writeFile(runner, await readFile(join(FIXTURES, "schedule", "runners", "123456.json")))
  await mkdir(join(server.agentDir, "schedule", "pending"), { recursive: true })
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  })
  try {
    const page = await desktop.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const stateDir = await registeredProjectStateDir(page, server.url, projectId)
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: "fixture-session",
      transcript: "Scheduled project transcript marker.",
    })
    await writeFile(join(server.agentDir, "schedule", "pending", "sch_abcdefghijkl.json"), JSON.stringify({
      version: 1,
      id: "sch_abcdefghijkl",
      sessionId: "fixture-session",
      sessionFile: null,
      cwd,
      prompt: "Review the scheduled project changes",
      createdAt: server.wallNow,
      dueAt: server.wallNow + 3_600_000,
      everyMs: null,
      fireCount: 2,
      lastFiredAt: server.wallNow,
      lastError: "Previous attempt reported an error",
    }))
    await page.goto(`${server.url}/omo-schedules`)
    await expect(page.getByTestId("omo-runner-badge")).toBeVisible()
    await expect(page.getByText("0 live of 1 records")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Review the scheduled project changes" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Open session transcript" }))
      .toHaveAttribute("href", `/sessions?projectId=${projectId}&session=fixture-session`)
    await page.getByRole("link", { name: "Open session transcript" }).click()
    await expect(page.getByLabel("Project", { exact: true })).toHaveValue(projectId)
    await expect(page.getByRole("button", { name: /Main fixture-sess/ })).toHaveAttribute("aria-current", "true")
    await expect(page.getByTestId("thread-controls")).toHaveCount(0)
    await expect(page.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
    await expect(page.getByText("Session ID fixture-session", { exact: true })).toBeVisible()
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "Scheduled project transcript marker." })).toBeVisible()
    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "omo-schedule-linked-session", width: 1440, height: 900, theme, evidenceDir: EVIDENCE_DIR })
      await capturePage(page, { name: "omo-schedule-linked-session", width: 1920, height: 1080, theme, evidenceDir: EVIDENCE_DIR })
    }
    await page.goto(`${server.url}/omo-schedules`)
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page.getByRole("alert").filter({ hasText: "omo could not cancel the schedule" })).toBeVisible()
    const command = "omo schedule cancel sch_abcdefghijkl"
    await expect(page.getByText(command, { exact: true })).toBeVisible()
    await page.getByRole("button", { name: "Copy manual command" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Command copied" })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(command)

    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "omo-schedules-cancel-style-after", width: 1440, height: 900, theme, evidenceDir: VISUAL_POLISH_EVIDENCE_DIR })
      await capturePage(page, { name: "omo-schedules-cancel-style-after", width: 1920, height: 1080, theme, evidenceDir: VISUAL_POLISH_EVIDENCE_DIR })
    }
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      permissions: ["clipboard-read", "clipboard-write"],
    })
    try {
      const mobilePage = await phone.newPage()
      await signIn(mobilePage, server.url)
      await mobilePage.goto(`${server.url}/omo-schedules`)
      await mobilePage.getByRole("link", { name: "Open session transcript" }).click()
      await expect(mobilePage.getByLabel("Project", { exact: true })).toHaveValue(projectId)
      await expect(mobilePage.getByRole("button", { name: /Main fixture-sess/ })).toHaveAttribute("aria-current", "true")
      await expect(mobilePage.locator(".transcript-line--assistant").filter({ hasText: "Scheduled project transcript marker." })).toBeVisible()
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "omo-schedule-linked-session", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await capturePage(mobilePage, { name: "omo-schedule-linked-session", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await assert320PixelReflow(mobilePage)
      }
      await mobilePage.goto(`${server.url}/omo-schedules`)
      await mobilePage.getByRole("button", { name: "Cancel" }).click()
      await expect(mobilePage.getByText(command, { exact: true })).toBeVisible()
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "omo-schedules-cancel-style-after", width: 390, height: 844, theme, evidenceDir: VISUAL_POLISH_EVIDENCE_DIR })
        await capturePage(mobilePage, { name: "omo-schedules-cancel-style-after", width: 320, height: 844, theme, evidenceDir: VISUAL_POLISH_EVIDENCE_DIR })
        await assert320PixelReflow(mobilePage)
      }
    } finally {
      await phone.close()
    }
  } finally {
    await desktop.close()
    await server.stop()
    await removeProject(cwd)
  }
})

test("omo-schedule link keeps an absent session unresolved within its project", async ({ browser }) => {
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await desktop.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const stateDir = await registeredProjectStateDir(page, server.url, projectId)
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: "same-project-other-session",
      transcript: "UNRELATED_SESSION_TRANSCRIPT",
    })
    await mkdir(join(server.agentDir, "schedule", "pending"), { recursive: true })
    await writeFile(join(server.agentDir, "schedule", "pending", "sch_missing12345.json"), JSON.stringify({
      version: 1,
      id: "sch_missing12345",
      sessionId: "missing-session",
      sessionFile: null,
      cwd,
      prompt: "Open a missing scheduled session",
      createdAt: server.wallNow,
      dueAt: server.wallNow + 3_600_000,
      everyMs: null,
      fireCount: 0,
      lastFiredAt: null,
      lastError: null,
    }))
    await page.goto(`${server.url}/omo-schedules`)
    const sessionLink = page.locator(`a[href="/sessions?projectId=${projectId}&session=missing-session"]`)
    await expect(sessionLink).toBeVisible()
    await sessionLink.click()
    await expect(page.getByLabel("Project", { exact: true })).toHaveValue(projectId)
    await expect(page.getByTestId("session-not-found"))
      .toHaveText("Session missing-session was not found in Todo 24 project.")
    await expect(page.getByText("Loading transcript…", { exact: true })).toHaveCount(0)
    await expect(page.getByRole("heading", { name: "Transcript", exact: true })).toHaveCount(1)
    await expect(page.getByTestId("thread-controls")).toHaveCount(0)
    await expect(page.locator(".sessions-tree__main[aria-current='true']")).toHaveCount(0)
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "UNRELATED_SESSION_TRANSCRIPT" })).toHaveCount(0)
    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "omo-schedule-missing-session", width: 1440, height: 900, theme, evidenceDir: EVIDENCE_DIR })
      await capturePage(page, { name: "omo-schedule-missing-session", width: 1920, height: 1080, theme, evidenceDir: EVIDENCE_DIR })
    }
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    })
    try {
      const mobilePage = await phone.newPage()
      await signIn(mobilePage, server.url)
      await mobilePage.goto(`${server.url}/sessions?project=${projectId}&session=missing-session&thread=same-project-other-session`)
      await expect(mobilePage.getByTestId("session-not-found"))
        .toHaveText("Session missing-session was not found in Todo 24 project.")
      await expect(mobilePage.locator(".transcript-line--assistant").filter({ hasText: "UNRELATED_SESSION_TRANSCRIPT" })).toHaveCount(0)
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "omo-schedule-missing-session", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await capturePage(mobilePage, { name: "omo-schedule-missing-session", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await assert320PixelReflow(mobilePage)
      }
      await mobilePage.goto(`${server.url}/sessions?projectId=${projectId}&thread=missing-session`)
      await expect(mobilePage.getByTestId("session-not-found"))
        .toHaveText("Thread missing-session has no session root in Todo 24 project.")
      await expect(mobilePage.locator(".transcript-line--assistant").filter({ hasText: "UNRELATED_SESSION_TRANSCRIPT" })).toHaveCount(0)
    } finally {
      await phone.close()
    }
  } finally {
    await desktop.close()
    await server.stop()
    await removeProject(cwd)
  }
})
