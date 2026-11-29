import { dirname, resolve } from "node:path"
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
const EVIDENCE_DIR = resolve(E2E_DIR, "../../../.omo/evidence/task-24-visual-polish-after")

test("editing a schedule keeps a cron timezone omitted from supported values", async ({ browser }) => {
  const timeZone = "Etc/GMT+5"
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
        name: "Stored timezone",
        trigger: { kind: "cron", expr: "0 9 * * *", tz: timeZone },
        target: { kind: "run", spec: { prompt: "Preserve this timezone while editing." } },
      },
    })
    expect(created.status()).toBe(201)
    await page.goto(`${server.url}/schedules`)
    await page.getByLabel("Project", { exact: true }).selectOption(projectId)
    await page.getByRole("button", { name: "Edit" }).click()
    await expect(page.getByLabel("Time zone")).toHaveValue(timeZone)
    const nextPreview = page.locator('section[aria-labelledby="preview-heading"] time').first()
    await expect(nextPreview).toBeVisible()
    await expect(nextPreview).toContainText("GMT-5")
    await expect(page.getByRole("button", { name: /Stored timezone/ })).toContainText(await nextPreview.innerText())
    expect(await page.evaluate((zone) => Intl.supportedValuesOf("timeZone").includes(zone), timeZone)).toBe(false)
    for (const theme of ["light", "dark"] as const) {
      await capturePage(page, { name: "schedules-stored-timezone", width: 1440, height: 900, theme, evidenceDir: EVIDENCE_DIR, middle: true })
      await capturePage(page, { name: "schedules-stored-timezone", width: 1920, height: 1080, theme, evidenceDir: EVIDENCE_DIR, middle: true })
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
      await mobilePage.getByRole("button", { name: "Edit" }).click()
      await expect(mobilePage.getByLabel("Time zone")).toHaveValue(timeZone)
      for (const theme of ["light", "dark"] as const) {
        await capturePage(mobilePage, { name: "schedules-stored-timezone", width: 390, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await capturePage(mobilePage, { name: "schedules-stored-timezone", width: 320, height: 844, theme, evidenceDir: EVIDENCE_DIR, middle: true })
        await assert320PixelReflow(mobilePage)
      }
    } finally {
      await phone.close()
    }
    await page.getByLabel("Schedule name").fill("Stored timezone edited")
    const update = page.waitForResponse((response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.startsWith("/api/v1/schedules/"))
    await page.getByRole("button", { name: "Save schedule" }).click()
    const saved = await update
    expect(saved.status()).toBe(200)
    expect(await saved.json()).toMatchObject({ trigger: { kind: "cron", tz: timeZone } })
  } finally {
    await context.close()
    await removeProject(cwd)
    await server.stop()
  }
})
