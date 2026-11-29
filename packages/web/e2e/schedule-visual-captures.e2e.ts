import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "@playwright/test"
import {
  assert320PixelReflow,
  capturePage,
  createGitProject,
  registerProject,
  removeProject,
  signIn,
  startAutomationServer,
} from "./automation-e2e-support"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const EVIDENCE_DIR = resolve(E2E_DIR, "../../../.omo/evidence/task-24-invalid-cron-feedback-fix-after")

test("schedules capture the new-draft state across viewports", async ({ browser }) => {
  test.setTimeout(90_000)
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await desktop.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    await page.goto(`${server.url}/schedules`)
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await expect(page.getByRole("heading", { name: "Create schedule" })).toBeVisible()
    await expect(page.getByText("Enter a valid trigger to preview upcoming fires.", { exact: true })).toBeVisible()
    for (const theme of ["light", "dark"] as const) {
      for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
        await capturePage(page, { name: "schedules-new-draft", width, height, theme, evidenceDir: EVIDENCE_DIR, middle: true })
      }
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
      await mobilePage.goto(`${server.url}/schedules`)
      await mobilePage.getByLabel("Project", { exact: true }).selectOption(projectId)
      await expect(mobilePage.getByRole("heading", { name: "Create schedule" })).toBeVisible()
      await expect(mobilePage.getByText("Enter a valid trigger to preview upcoming fires.", { exact: true })).toBeVisible()
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "schedules-new-draft", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await capturePage(mobilePage, { name: "schedules-new-draft", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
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

test("schedules capture the invalid-cron inline error across viewports", async ({ browser }) => {
  test.setTimeout(90_000)
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await desktop.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    await page.goto(`${server.url}/schedules`)
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await expect(page.getByText("Requesting preview from the daemon…")).toHaveCount(0)
    const validPreview = page.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules/preview` &&
      response.request().postData()?.includes('"expr":"0 9 * * *"') === true)
    await page.getByLabel("Cron expression").fill("0 9 * * *")
    expect((await validPreview).status()).toBe(200)
    const preview = page.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules/preview` &&
      response.request().postData()?.includes('"expr":"not a cron"') === true)
    await page.getByLabel("Cron expression").fill("not a cron")
    const previewResponse = await preview
    expect(previewResponse.status()).toBe(400)
    expect(await previewResponse.json()).toEqual({
      error: {
        code: "invalid_arguments",
        message: "trigger.expr must be a valid five-field cron expression",
      },
    })
    await page.getByLabel("Time zone").selectOption("America/Los_Angeles")
    await page.getByLabel("Schedule name").fill("Invalid cron")
    await page.getByLabel("Prompt").fill("This schedule should be rejected by the server.")
    const creation = page.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules`)
    await page.getByRole("button", { name: "Create schedule" }).last().click()
    const rejected = await creation
    expect(rejected.status()).toBe(400)
    expect(await rejected.json()).toEqual({
      error: {
        code: "invalid_arguments",
        message: "trigger.expr must be a valid five-field cron expression",
      },
    })
    const cronField = page.getByLabel("Cron expression")
    await expect(cronField).toHaveAttribute("aria-describedby", "cron-validation-error")
    await expect(page.locator("#cron-validation-error")).toHaveText("trigger.expr must be a valid five-field cron expression")
    await expect(page.locator("form").getByRole("alert")).toHaveCount(1)
    const previewRegion = page.locator('section[aria-labelledby="preview-heading"]')
    await expect(previewRegion.getByText("Preview unavailable until the cron expression is corrected.")).toBeVisible()
    await expect(previewRegion.getByText("trigger.expr must be a valid five-field cron expression", { exact: true })).toHaveCount(0)
    for (const theme of ["light", "dark"] as const) {
      for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
        await capturePage(page, { name: "schedules-invalid-cron", width, height, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await page.locator("#cron-validation-error").scrollIntoViewIfNeeded()
        await page.screenshot({ path: join(EVIDENCE_DIR, `schedules-invalid-cron-${width}-${theme}-field.png`) })
      }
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
      await mobilePage.goto(`${server.url}/schedules`)
      await mobilePage.getByLabel("Project", { exact: true }).selectOption(projectId)
      await mobilePage.getByLabel("Cron expression").fill("not a cron")
      await mobilePage.getByLabel("Time zone").selectOption("America/Los_Angeles")
      await mobilePage.getByLabel("Schedule name").fill("Invalid cron")
      await mobilePage.getByLabel("Prompt").fill("This schedule should be rejected by the server.")
      const mobileCreation = mobilePage.waitForResponse((response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules`)
      await mobilePage.getByRole("button", { name: "Create schedule" }).last().click()
      expect((await mobileCreation).status()).toBe(400)
      await expect(mobilePage.getByLabel("Cron expression")).toHaveAttribute("aria-describedby", "cron-validation-error")
      await expect(mobilePage.locator("#cron-validation-error"))
        .toHaveText("trigger.expr must be a valid five-field cron expression")
      await expect(mobilePage.locator("form").getByRole("alert")).toHaveCount(1)
      const previewRegion = mobilePage.locator('section[aria-labelledby="preview-heading"]')
      await expect(previewRegion.getByText("Preview unavailable until the cron expression is corrected.")).toBeVisible()
      await expect(previewRegion.getByText("trigger.expr must be a valid five-field cron expression", { exact: true })).toHaveCount(0)
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "schedules-invalid-cron", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await mobilePage.locator("#cron-validation-error").scrollIntoViewIfNeeded()
        await mobilePage.screenshot({ path: join(EVIDENCE_DIR, `schedules-invalid-cron-390-${theme}-field.png`) })
        await capturePage(mobilePage, { name: "schedules-invalid-cron", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await mobilePage.locator("#cron-validation-error").scrollIntoViewIfNeeded()
        await mobilePage.screenshot({ path: join(EVIDENCE_DIR, `schedules-invalid-cron-320-${theme}-field.png`) })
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

test("editing an errored schedule associates cron validation with its field", async ({ browser }) => {
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const identityResponse = await page.request.get(`${server.url}/api/v1/me`)
    const identity: unknown = await identityResponse.json()
    if (typeof identity !== "object" || identity === null ||
      !("csrfToken" in identity) || typeof identity.csrfToken !== "string") {
      throw new TypeError("browser identity response is missing its CSRF token")
    }
    const created = await page.request.post(`${server.url}/api/v1/projects/${projectId}/schedules`, {
      headers: {
        Origin: server.url,
        "X-CSRF-Token": identity.csrfToken,
        "Idempotency-Key": crypto.randomUUID(),
      },
      data: {
        name: "Existing errored schedule",
        trigger: { kind: "cron", expr: "0 9 * * *", tz: "America/Los_Angeles" },
        target: { kind: "run", spec: { prompt: "Verify an existing errored schedule." } },
      },
    })
    expect(created.status()).toBe(201)
    const createdSchedule: unknown = await created.json()
    if (typeof createdSchedule !== "object" || createdSchedule === null ||
      !("id" in createdSchedule) || typeof createdSchedule.id !== "string") {
      throw new TypeError("created schedule response is invalid")
    }
    const scheduleId = createdSchedule.id
    await page.route(`**/api/v1/projects/${projectId}/schedules`, async (route) => {
      const response = await route.fetch()
      const payload: unknown = await response.json()
      if (typeof payload !== "object" || payload === null ||
        !("items" in payload) || !Array.isArray(payload.items)) {
        throw new TypeError("schedule list response is invalid")
      }
      const scheduleItems: readonly unknown[] = payload.items
      const items = scheduleItems.map((item) => {
        if (typeof item !== "object" || item === null || !("id" in item) || item.id !== scheduleId) return item
        return {
          ...item,
          trigger: { kind: "cron", expr: "not a cron", tz: "America/Los_Angeles" },
          state: "errored",
          errorReason: "trigger.expr must be a valid five-field cron expression",
        }
      })
      await route.fulfill({ response, json: { ...payload, items } })
    })
    await page.goto(`${server.url}/schedules`)
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await expect(page.getByRole("button", { name: /Existing errored schedule/ })).toBeVisible()
    await page.getByRole("button", { name: "Edit" }).click()
    await expect(page.getByLabel("Cron expression")).toHaveAttribute("aria-describedby", "cron-validation-error")
    await expect(page.locator("#cron-validation-error"))
      .toHaveText("trigger.expr must be a valid five-field cron expression")
    const previewRegion = page.locator('section[aria-labelledby="preview-heading"]')
    await expect(previewRegion.getByText("Preview unavailable until the cron expression is corrected.")).toBeVisible()
    await expect(previewRegion.getByText("trigger.expr must be a valid five-field cron expression", { exact: true })).toHaveCount(0)
  } finally {
    await context.close()
    await removeProject(cwd)
    await server.stop()
  }
})
