import { expect, test } from "@playwright/test"
import {
  createGitProject,
  registerProject,
  removeProject,
  signIn,
  startAutomationServer,
} from "./automation-e2e-support"

test("primary routes keep 320-pixel reflow with unbroken text and WCAG spacing", async ({ browser }) => {
  const server = await startAutomationServer()
  let cwd: string | undefined
  let context: Awaited<ReturnType<typeof browser.newContext>> | undefined
  try {
    cwd = await createGitProject(server)
    context = await browser.newContext({ viewport: { width: 320, height: 844 } })
    const page = await context.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const routes = [
      "/login",
      "/projects",
      `/sessions?projectId=${encodeURIComponent(projectId)}`,
      "/graph",
      "/schedules",
      "/omo-schedules",
      "/loops",
      "/runs",
      "/audit",
      "/admin",
    ] as const
    const checkCurrentPage = async (name: string): Promise<void> => {
      await page.evaluate(() => {
        const style = document.createElement("style")
        style.textContent = "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-block: 2em !important; }"
        document.head.append(style)
        const token = "Unbrokencontentstresstoken".repeat(12)
        for (const element of document.querySelectorAll("body *")) {
          const last = element.lastChild
          if (last === null || last.nodeType !== Node.TEXT_NODE || last.textContent?.trim() === "") continue
          if (["SCRIPT", "STYLE", "TEXTAREA", "OPTION", "TITLE"].includes(element.tagName)) continue
          last.textContent += ` ${token}`
        }
      })
      const dimensions = await page.evaluate(() => ({
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }))
      expect(dimensions.viewport, `${name} viewport`).toBe(320)
      expect(dimensions.document, `${name} document width`).toBeLessThanOrEqual(320)
      expect(dimensions.body, `${name} body width`).toBeLessThanOrEqual(320)
    }

    for (const route of routes) {
      await page.goto(`${server.url}${route}`)
      await expect(page.locator("main h1")).toBeVisible()
      if (route === "/graph" || route === "/schedules" || route === "/loops") {
        await page.getByLabel("Project", { exact: true }).selectOption(projectId)
      }
      await checkCurrentPage(route)
    }

    await page.goto(`${server.url}/projects`)
    await page.getByRole("button", { name: /Edit settings/ }).click()
    await expect(page.getByRole("heading", { name: "Project settings" })).toBeVisible()
    await checkCurrentPage("project settings")
  } finally {
    if (context !== undefined) await context.close()
    await server.stop()
    if (cwd !== undefined) await removeProject(cwd)
  }
})
