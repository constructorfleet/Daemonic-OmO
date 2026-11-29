import { expect } from "@playwright/test"
import { join } from "node:path"
import type { Page } from "@playwright/test"

export async function expectFocusedGraphReadable(
  page: Page,
  totalNodes: number,
): Promise<void> {
  const canvas = page.getByTestId("graph-canvas").first()
  const guidance = canvas.getByTestId("graph-view-guidance")
  await expect(guidance).toBeVisible()
  await expect(guidance).toHaveText(`Focus mode shows a connected pair; ${totalNodes} total. Fit View shows all; zoom to inspect.`)
  const centeredConnectedPair = await canvas.evaluate((element) => {
    const flow = element.querySelector(".react-flow")
    if (flow === null) return false
    const canvasBounds = flow.getBoundingClientRect()
    const nodes = new Map([...flow.querySelectorAll<HTMLElement>('[data-testid="graph-node"]')]
      .flatMap((node) => {
        const id = node.getAttribute("data-node-id")
        const bounds = node.getBoundingClientRect()
        const visible = id !== null
          && bounds.width >= 180
          && bounds.height >= 140
          && bounds.left >= canvasBounds.left
          && bounds.top >= canvasBounds.top
          && bounds.right <= canvasBounds.right
          && bounds.bottom <= canvasBounds.bottom
        return visible && id !== null ? [[id, bounds] as const] : []
      }))
    const centerX = canvasBounds.left + canvasBounds.width / 2
    const centerY = canvasBounds.top + canvasBounds.height / 2
    return [...flow.querySelectorAll<SVGGElement>(".react-flow__edge")].some((edge) => {
      const id = edge.getAttribute("data-id")
      if (id === null) return false
      const split = id.indexOf("->")
      if (split < 0) return false
      const source = nodes.get(id.slice(0, split))
      const target = nodes.get(id.slice(split + 2))
      const path = edge.querySelector(".react-flow__edge-path")
      if (source === undefined || target === undefined || path === null) return false
      const pathStyle = getComputedStyle(path)
      const pathBounds = path.getBoundingClientRect()
      const pathIntersectsCanvas = pathBounds.right >= canvasBounds.left
        && pathBounds.left <= canvasBounds.right
        && pathBounds.bottom >= canvasBounds.top
        && pathBounds.top <= canvasBounds.bottom
      const pairCenterX = (source.left + source.right + target.left + target.right) / 4
      const pairCenterY = (source.top + source.bottom + target.top + target.bottom) / 4
      return pathStyle.visibility === "visible"
        && pathStyle.stroke !== "none"
        && pathIntersectsCanvas
        && Math.abs(pairCenterX - centerX) <= canvasBounds.width * 0.2
        && Math.abs(pairCenterY - centerY) <= canvasBounds.height * 0.2
    })
  })
  expect(centeredConnectedPair).toBe(true)
}

export async function expectGraphFullyFitted(page: Page, totalNodes: number): Promise<void> {
  await expect(page.getByTestId("graph-view-guidance").first())
    .toHaveText(`Overview: all ${totalNodes} nodes. Zoom and pan to inspect details.`)
  await expect.poll(async () => page.getByTestId("graph-canvas").first().evaluate((canvas) => {
    const flow = canvas.querySelector(".react-flow")
    if (flow === null) return { outside: ["missing-flow"], tooSmall: [] }
    const canvasBounds = flow.getBoundingClientRect()
    const nodes = [...flow.querySelectorAll(".react-flow__node")].map((node) => {
      const bounds = node.getBoundingClientRect()
      return {
        id: node.getAttribute("data-id") ?? "unknown",
        inside: bounds.left >= canvasBounds.left
          && bounds.top >= canvasBounds.top
          && bounds.right <= canvasBounds.right
          && bounds.bottom <= canvasBounds.bottom,
        readable: bounds.width >= 24 && bounds.height >= 18,
      }
    })
    return {
      outside: nodes.filter((node) => !node.inside).map((node) => node.id),
      tooSmall: nodes.filter((node) => !node.readable).map((node) => node.id),
    }
  })).toEqual({ outside: [], tooSmall: [] })
}

export async function verifyCompactGraphLayout(page: Page, captureDir: string): Promise<void> {
  const graphModes = ["Task graph", "DAG runs", "Saved definitions"] as const
  const stressToken = "Unbrokencontentstresstoken".repeat(12)
  const modeButtons = page.getByRole("navigation", { name: "Graph mode" }).getByRole("button")
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      for (const [index, label] of graphModes.entries()) {
        const button = modeButtons.nth(index)
        await button.evaluate((element, { text, token }) => {
          element.textContent = `${text} ${token}`
        }, { text: label, token: stressToken })
        const layout = await button.evaluate((element) => {
          const bounds = element.getBoundingClientRect()
          const range = document.createRange()
          range.selectNodeContents(element)
          return {
            left: bounds.left,
            right: bounds.right,
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            textLines: range.getClientRects().length,
            documentWidth: document.documentElement.clientWidth,
            documentScrollWidth: document.documentElement.scrollWidth,
          }
        })
        expect(layout.left).toBeGreaterThanOrEqual(0)
        expect(layout.right).toBeLessThanOrEqual(width)
        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth)
        expect(layout.textLines).toBeGreaterThan(1)
        expect(layout.documentScrollWidth).toBe(layout.documentWidth)
        await button.evaluate((element, text) => {
          element.textContent = text
        }, label)
      }
    }
  }

  const attribution = page.locator(".graph-canvas .react-flow__attribution a").first()
  await page.setViewportSize({ width: 320, height: 844 })
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme })
    let attributionFocused = false
    for (let index = 0; index < 40; index++) {
      await page.keyboard.press("Tab")
      if (await attribution.evaluate((element) => element === document.activeElement)) {
        attributionFocused = true
        break
      }
    }
    expect(attributionFocused).toBe(true)
    const target = await attribution.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return {
        width: bounds.width,
        height: bounds.height,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      }
    })
    expect(target.width).toBeGreaterThanOrEqual(44)
    expect(target.height).toBeGreaterThanOrEqual(44)
    expect(target.outlineStyle).toBe("solid")
    expect(target.outlineWidth).toBe("2px")
    await page.screenshot({
      path: join(captureDir, `task-22-graph-attribution-focus-320-${colorScheme}.png`),
    })
  }
}
