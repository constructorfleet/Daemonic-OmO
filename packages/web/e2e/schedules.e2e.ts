import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import {
  capturePage,
  assert320PixelReflow,
  createGitProject,
  registerProject,
  removeProject,
  signIn,
  startAutomationServer,
} from "./automation-e2e-support"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const EVIDENCE_DIR = resolve(E2E_DIR, "../../../.omo/evidence/task-24-after")

test("schedules create a DST-aware cron, fire now, pause and resume", async ({ browser }) => {
  test.setTimeout(90_000)
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    timezoneId: "America/Los_Angeles",
  })
  try {
    const page = await desktop.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    await page.goto(`${server.url}/schedules`)
    await expect(page.getByRole("heading", { level: 1, name: "Schedules" })).toBeVisible()
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await page.getByLabel("Schedule name").fill("DST review")
    await page.getByLabel("Cron expression").fill("30 2 14 3 *")
    await page.getByLabel("Time zone").selectOption("America/Los_Angeles")
    await page.getByLabel("Prompt").fill("Review the project changes.")
    const creation = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules`)
    await page.getByRole("button", { name: "Create schedule" }).last().click()
    const created = await creation
    expect(created.status()).toBe(201)
    await expect(page.getByRole("heading", { name: "Next 10 fires" })).toBeVisible()
    await expect(page.getByText("gap shifted", { exact: true }).first()).toBeVisible()

    const fire = page.waitForResponse((response) => response.request().method() === "POST" && /\/schedules\/[^/]+\/fire$/.test(new URL(response.url()).pathname))
    await page.getByRole("button", { name: "Fire now" }).click()
    expect((await fire).status()).toBe(201)
    await server.advanceClock(0)
    await expect(page.getByTestId("schedule-run")).toHaveCount(1)

    await page.getByRole("button", { name: "Pause" }).click()
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible()
    await page.getByRole("button", { name: "Resume" }).click()
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
    await page.getByRole("button", { name: "Edit" }).click()
    await expect(page.getByRole("heading", { name: "Edit DST review" })).toBeVisible()

    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "schedules-form-preview", width: 1440, height: 900, theme, evidenceDir: EVIDENCE_DIR, middle: true })
      await capturePage(page, { name: "schedules-form-preview", width: 1920, height: 1080, theme, evidenceDir: EVIDENCE_DIR, middle: true })
    }

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      timezoneId: "America/Los_Angeles",
    })
    try {
      const mobilePage = await phone.newPage()
      await signIn(mobilePage, server.url)
      await mobilePage.goto(`${server.url}/schedules`)
      await expect(mobilePage.getByRole("heading", { name: "Next 10 fires" })).toBeVisible()
      await mobilePage.getByRole("button", { name: "Edit" }).click()
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "schedules-form-preview", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await capturePage(mobilePage, { name: "schedules-form-preview", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await assert320PixelReflow(mobilePage)
      }
    } finally {
      await phone.close()
    }
  } finally {
    await desktop.close()
    await removeProject(cwd)
    await server.stop()
  }
})

test("schedules show a marker-completed loop timeline", async ({ browser }) => {
  const server = await startAutomationServer(resolve(E2E_DIR, "fixtures/agent"))
  const cwd = await createGitProject(server)
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    await page.goto(`${server.url}/loops`)
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await page.getByLabel("Prompt").fill("Finish the requested repository change.")
    const creation = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === `/api/v1/projects/${projectId}/loops`)
    await page.getByRole("button", { name: "Create loop" }).last().click()
    const created = await creation
    expect(created.status()).toBe(201)
    const loopValue: unknown = await created.json()
    if (typeof loopValue !== "object" || loopValue === null || !("id" in loopValue) ||
      typeof loopValue.id !== "string" || !("nonce" in loopValue) || typeof loopValue.nonce !== "string") {
      throw new TypeError("created loop response is missing its id or marker nonce")
    }
    await expect(page.locator('[data-testid="loop-iteration"]')).toHaveCount(1)
    const runsResponse = await page.request.get(`${server.url}/api/v1/runs?projectId=${encodeURIComponent(projectId)}`)
    const runsValue: unknown = await runsResponse.json()
    if (typeof runsValue !== "object" || runsValue === null || !("items" in runsValue) || !Array.isArray(runsValue.items)) {
      throw new TypeError("project run list is invalid")
    }
    const run = runsValue.items.find((item) => typeof item === "object" && item !== null && "loopId" in item && item.loopId === loopValue.id)
    if (typeof run !== "object" || run === null || !("threadId" in run) || typeof run.threadId !== "string" ||
      !("sessionFile" in run) || typeof run.sessionFile !== "string") {
      throw new TypeError("loop iteration is missing its thread or transcript file")
    }
    const path = relative(server.agentDir, run.sessionFile)
    const transcriptResponse = await page.request.post(`${server.url}/__test/fixtures/append`, {
      data: {
        path,
        line: JSON.stringify({
          type: "message",
          id: "marker-result",
          message: { role: "assistant", content: [{ type: "text", text: `LOOP_DONE ${loopValue.nonce}` }] },
        }),
      },
    })
    expect(transcriptResponse.status()).toBe(204)
    await server.advanceClock(0)
    await server.completeThread(run.threadId)
    await expect(page.getByRole("heading", { name: "Loop · succeeded" })).toBeVisible()
    await expect(page.getByText("Stop reason: Done predicate satisfied")).toBeVisible()
    await expect(page.getByText("Marker found", { exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Remaining budgets" })).toBeVisible()
    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "loops-marker-timeline", width: 1440, height: 900, theme, evidenceDir: EVIDENCE_DIR })
      await capturePage(page, { name: "loops-marker-timeline", width: 1920, height: 1080, theme, evidenceDir: EVIDENCE_DIR })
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
      await mobilePage.goto(`${server.url}/loops`)
      await expect(mobilePage.getByText("Marker found", { exact: true })).toBeVisible()
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "loops-marker-timeline", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await capturePage(mobilePage, { name: "loops-marker-timeline", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR })
        await assert320PixelReflow(mobilePage)
      }
    } finally {
      await phone.close()
    }
    await page.getByRole("button", { name: "Create loop" }).first().click()
    await page.getByLabel("Prompt").fill("Stop this loop from the page.")
    const cancelledLoopCreate = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === `/api/v1/projects/${projectId}/loops`)
    await page.getByRole("button", { name: "Create loop" }).last().click()
    expect((await cancelledLoopCreate).status()).toBe(201)
    await page.getByRole("button", { name: "Cancel loop" }).click()
    await expect(page.getByRole("heading", { name: "Loop · cancelled" })).toBeVisible()
  } finally {
    await context.close()
    await removeProject(cwd)
    await server.stop()
  }
})
