import { expect } from "@playwright/test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import type { ParityServer } from "./session-parity-support"

type GraphSurface = "tasks" | "runs" | "definitions"

type CaptureGraphSurfaceOptions = {
  readonly page: Page
  readonly server: ParityServer
  readonly surface: GraphSurface
  readonly outDir: string
}

const captureViewports = [
  { width: 320, height: 844 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const

const graphSurfaces = {
  tasks: { button: "Task graph", ready: '[data-testid="graph-node"]' },
  runs: { button: "DAG runs", ready: '[data-testid="graph-run-counts"]' },
  definitions: { button: "Saved definitions", ready: ".graph-definition-list" },
} satisfies Record<GraphSurface, { button: string; ready: string }>

async function pageWithInlineStyles(page: Page, server: ParityServer): Promise<string> {
  const stylesheetHrefs = await page.locator('link[rel="stylesheet"]').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const href = element.getAttribute("href")
      return href === null ? [] : [href]
    }))
  const stylesheets = await Promise.all(stylesheetHrefs.map(async (href) => {
    const response = await page.request.get(new URL(href, server.url).href)
    if (!response.ok()) throw new Error(`Graph stylesheet fetch failed with ${response.status()}`)
    return response.text()
  }))
  return (await page.content())
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b(?=[^>]*rel=["']stylesheet["'])[^>]*>/gi, "")
    .replace("<head>", `<head><base href="${server.url}/"><style>${stylesheets.join("\n")}</style>`)
}

export async function captureGraphSurface({
  page,
  server,
  surface,
  outDir,
}: CaptureGraphSurfaceOptions): Promise<void> {
  const view = graphSurfaces[surface]
  await page.getByRole("button", { name: view.button }).click()
  await expect(page.locator(view.ready).first()).toBeVisible()
  await mkdir(outDir, { recursive: true })

  for (const viewport of captureViewports) {
    await page.setViewportSize(viewport)
    const resetSurface: GraphSurface = surface === "tasks" ? "runs" : "tasks"
    await page.getByRole("button", { name: graphSurfaces[resetSurface].button }).click()
    await expect(page.locator(graphSurfaces[resetSurface].ready).first()).toBeVisible()
    await page.getByRole("button", { name: view.button }).click()
    await expect(page.locator(view.ready).first()).toBeVisible()
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      const layout = await page.evaluate(() => {
        const workspace = document.querySelector<HTMLElement>("main.workspace__content")
        const scroller = innerWidth >= 768 && workspace !== null
          ? workspace
          : document.scrollingElement
        const scrollOwner = scroller !== null && scroller.scrollHeight > scroller.clientHeight
          ? innerWidth >= 768 && workspace !== null
            ? "main.workspace__content"
            : "document"
          : null
        scroller?.scrollTo(0, 0)
        const overflowingControls = [...document.querySelectorAll(
          ".graph-explorer button, .graph-explorer select, .graph-explorer label, .graph-explorer nav, .graph-explorer p, .graph-explorer h2, .graph-explorer .graph-details, .graph-explorer .graph-definition-list",
        )]
          .filter((element) => !element.closest(".graph-canvas"))
          .flatMap((element) => {
            const bounds = element.getBoundingClientRect()
            const visible = bounds.width > 0 && bounds.height > 0
            return visible && (bounds.left < 0 || bounds.right > innerWidth)
              ? [`${element.tagName.toLowerCase()}.${element.className.toString()}`]
              : []
          })
        return { scrollOwner, overflowingControls }
      })
      const prefix = `task-22-graph-${surface}-${viewport.width}-${colorScheme}`
      await page.screenshot({ path: join(outDir, `${prefix}.png`) })
      if (viewport.width <= 390) {
        await page.locator(".graph-canvas").first().screenshot({ path: join(outDir, `${prefix}-canvas.png`) })
      }
      await writeFile(join(outDir, `${prefix}-layout.json`), JSON.stringify({
        viewport,
        colorScheme,
        ...layout,
      }, null, 2))
      if (viewport.width <= 390 && colorScheme === "light") {
        await writeFile(join(outDir, `${prefix}.html`), await pageWithInlineStyles(page, server))
      }

      if (viewport.width <= 390) {
        expect(layout.overflowingControls, `${prefix} non-canvas controls overflow`)
          .toEqual([])
      }
      if (layout.scrollOwner !== null) {
        await page.evaluate((scrollOwner) => {
          const scroller = scrollOwner === "document"
            ? document.scrollingElement
            : document.querySelector<HTMLElement>(scrollOwner)
          scroller?.scrollTo(0, scroller.scrollHeight)
        }, layout.scrollOwner)
        await page.screenshot({ path: join(outDir, `${prefix}-end.png`) })
      }
    }
  }
}

export async function captureGraphFitView(
  page: Page,
  server: ParityServer,
  surface: GraphSurface,
  outDir: string,
): Promise<void> {
  await mkdir(outDir, { recursive: true })
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ] as const) {
    await page.setViewportSize(viewport)
    await page.locator(".graph-canvas").first().scrollIntoViewIfNeeded()
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      await page.screenshot({
        path: join(outDir, `task-22-graph-${surface}-fit-${viewport.width}-${colorScheme}.png`),
      })
      if (viewport.width === 1440 && colorScheme === "light") {
        await writeFile(
          join(outDir, `task-22-graph-${surface}-fit-${viewport.width}-${colorScheme}.html`),
          await pageWithInlineStyles(page, server),
        )
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: "light" })
  await page.evaluate(() => document.querySelector<HTMLElement>("main.workspace__content")?.scrollTo(0, 0))
}
