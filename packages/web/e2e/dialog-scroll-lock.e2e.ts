import { expect, test } from "@playwright/test"
import { mkdir, rm } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import {
  createGitProject,
  registerProject,
  signIn,
  startRunE2eServer,
} from "./run-e2e-helpers"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const EVIDENCE_ROOT = resolve(E2E_DIR, "../../../.omo/evidence")
const CAPTURE_SET = process.env["SCROLL_LOCK_CAPTURE"] ?? "after"

test("run launcher contains wheel scrolling to its modal while locking the page owner", async ({ page }) => {
  test.setTimeout(120_000)
  const server = await startRunE2eServer()
  const projects: string[] = []
  try {
    await signIn(page, server.info.url)
    for (let index = 0; index < 20; index++) {
      const cwd = await createGitProject()
      projects.push(cwd)
      await registerProject(page, cwd, `scroll-lock-project-${index}`)
    }

    for (const viewport of [
      { width: 1440, height: 600 },
      { width: 390, height: 844 },
      { width: 390, height: 320 },
    ]) {
      await page.setViewportSize(viewport)
      await page.goto(`${server.info.url}/projects`)
      await page.getByRole("heading", { name: "scroll-lock-project-19", exact: true }).waitFor({ state: "visible" })
      const before = await pageOwner(page, viewport.width)
      expect(before.scrollHeight).toBeGreaterThan(before.clientHeight)

      await page.mouse.move(viewport.width - 12, viewport.height - 12)
      await page.mouse.wheel(0, 180)
      await expect.poll(async () => (await pageOwner(page, viewport.width)).scrollTop)
        .toBeGreaterThan(before.scrollTop)

      await page.getByRole("button", { name: "New agent", exact: true }).first().click()
      const dialog = page.getByRole("dialog", { name: "New agent in scroll-lock-project-0" })
      await expect(dialog).toBeVisible()
      await setPageOwnerTop(page, viewport.width, 0)
      if (viewport.height <= 500) {
        const dialogMetrics = await dialog.evaluate((element) => ({
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
        }))
        expect(dialogMetrics.scrollHeight).toBeGreaterThan(dialogMetrics.clientHeight)
      }

      for (const theme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: theme })
        await mkdir(join(EVIDENCE_ROOT, `task-29-scroll-lock-${CAPTURE_SET}`), { recursive: true })
        await page.screenshot({
          path: join(EVIDENCE_ROOT, `task-29-scroll-lock-${CAPTURE_SET}`, `${viewport.width}-${viewport.height}-${theme}.png`),
          fullPage: false,
        })
      }

      const lockedTop = (await pageOwner(page, viewport.width)).scrollTop
      await page.mouse.move(5, 5)
      await page.mouse.wheel(0, 180)
      await nextPaint(page)
      expect.soft((await pageOwner(page, viewport.width)).scrollTop).toBe(lockedTop)

      if (viewport.height <= 500) {
        const box = await dialog.boundingBox()
        if (box === null) throw new TypeError("run launcher dialog has no rendered bounds")
        await dialog.evaluate((element) => { element.scrollTop = 0 })
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.wheel(0, 180)
        await expect.poll(() => dialog.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
      }

      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
      await setPageOwnerTop(page, viewport.width, 0)
      const unlockedTop = (await pageOwner(page, viewport.width)).scrollTop
      await page.mouse.move(viewport.width - 12, viewport.height - 12)
      await page.mouse.wheel(0, 180)
      await expect.poll(async () => (await pageOwner(page, viewport.width)).scrollTop)
        .toBeGreaterThan(unlockedTop)

      if (viewport.width === 390 && viewport.height === 320) {
        await page.getByRole("button", { name: "Edit settings for scroll-lock-project-0" }).click()
        await expect(page.getByRole("heading", { name: "Project settings" })).toBeVisible()
        const settingsPage = await pageOwner(page, viewport.width)
        expect(settingsPage.scrollHeight).toBeGreaterThan(settingsPage.clientHeight)
        await page.getByLabel("Allow full-access loop checks").click()
        const confirmation = page.getByRole("dialog", { name: "Allow loop checks" })
        await expect(confirmation).toBeVisible()
        for (const theme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: theme })
          await page.screenshot({
            path: join(EVIDENCE_ROOT, `task-29-scroll-lock-${CAPTURE_SET}`, `full-access-${viewport.width}-${viewport.height}-${theme}.png`),
            fullPage: false,
          })
        }
        await setPageOwnerTop(page, viewport.width, 0)
        const confirmationTop = (await pageOwner(page, viewport.width)).scrollTop
        await page.mouse.move(5, 5)
        await page.mouse.wheel(0, 180)
        await nextPaint(page)
        expect.soft((await pageOwner(page, viewport.width)).scrollTop).toBe(confirmationTop)
        await page.keyboard.press("Escape")
        await expect(confirmation).toHaveCount(0)
      }
    }
  } finally {
    await server.close()
    await Promise.all(projects.map((cwd) => rm(cwd, { recursive: true, force: true })))
  }
})

async function pageOwner(page: import("@playwright/test").Page, width: number) {
  return page.evaluate((compact) => {
    const owner = compact
      ? document.scrollingElement
      : document.querySelector<HTMLElement>("main.workspace__content")
    if (!(owner instanceof HTMLElement)) throw new TypeError("the documented page scroll owner is missing")
    return { clientHeight: owner.clientHeight, scrollHeight: owner.scrollHeight, scrollTop: owner.scrollTop }
  }, width < 768)
}

async function setPageOwnerTop(page: import("@playwright/test").Page, width: number, top: number): Promise<void> {
  await page.evaluate(({ compact, nextTop }) => {
    const owner = compact
      ? document.scrollingElement
      : document.querySelector<HTMLElement>("main.workspace__content")
    if (!(owner instanceof HTMLElement)) throw new TypeError("the documented page scroll owner is missing")
    owner.scrollTop = nextTop
  }, { compact: width < 768, nextTop: top })
}

async function nextPaint(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
}
