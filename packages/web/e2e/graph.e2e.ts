import { expect, test } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { captureGraphFitView, captureGraphSurface } from "./graph-capture-support"
import { cleanupGraphFixtures, isRecord, seedGraphTasks } from "./graph-fixture-support"
import {
  expectFocusedGraphReadable,
  expectGraphFullyFitted,
  verifyCompactGraphLayout,
} from "./graph-layout-support"
import {
  advanceClock,
  appendFixture,
  fixtureAgentPath,
  startParityServer,
} from "./session-parity-support"
import type { ParityServer } from "./session-parity-support"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const dagRunPath = join(E2E_DIR, "fixtures/graph-run-12.json")
const captureDir = join(E2E_DIR, "../../../.omo/evidence/task-22-readability-after")

let server: ParityServer
let stopServer: (() => Promise<void>) | undefined

test.beforeAll(async () => {
  const started = await startParityServer()
  server = started.server
  stopServer = started.stop
})

test.afterAll(async () => {
  await stopServer?.()
  await cleanupGraphFixtures()
})

test("graph renders 300 tasks within the performance budget", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    await seedGraphTasks({ page, server, count: 300 })

    await page.addInitScript(() => performance.mark("graph-start"))
    await page.goto(`${server.url}/graph`)
    await expect(page.locator('[data-testid="graph-node"]')).toHaveCount(301, { timeout: 5_000 })
    const renderElapsed = await page.evaluate(() => {
      performance.mark("graph-rendered")
      return performance.measure("graph-render", "graph-start", "graph-rendered").duration
    })
    expect(renderElapsed).toBeLessThan(1_000)
    await expectFocusedGraphReadable(page, 301)
    await page.getByRole("button", { name: /fit view/i }).click()
    await expectGraphFullyFitted(page, 301)
    await captureGraphFitView(page, server, "tasks", captureDir)
  } finally {
    await context.close()
  }
})

test("a graph small enough to need no view guidance still paints its nodes", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    const project = await seedGraphTasks({ page, server, count: 1 })
    await page.goto(`${server.url}/graph`)
    await page.getByLabel("Project").selectOption(project.id)
    const nodes = page.locator('[data-testid="graph-node"]')
    await expect(nodes).toHaveCount(2)
    await expect(page.getByTestId("graph-view-guidance")).toHaveCount(0)
    const frame = await page.getByTestId("graph-canvas").locator(".react-flow").boundingBox()
    if (frame === null) throw new TypeError("graph flow viewport has no layout box")
    expect(frame.height).toBeGreaterThan(0)
    for (const node of await nodes.all()) {
      const box = await node.boundingBox()
      if (box === null) throw new TypeError("graph node has no layout box")
      expect(box.y >= frame.y && box.y + box.height <= frame.y + frame.height).toBe(true)
    }
  } finally {
    await context.close()
  }
})

test("graph supports transcript navigation and complete DAG records", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    const project = await seedGraphTasks({ page, server, count: 12, sendOwner: true })
    if (project.ownerSessionId === undefined) throw new TypeError("Graph fixture owner session was not seeded")
    const dagFile = fixtureAgentPath(server, join(project.stateDir, "dag", "runs", "qa-dag-run-12.json"))
    const dagValue: unknown = JSON.parse(await readFile(dagRunPath, "utf8"))
    if (!isRecord(dagValue)) throw new TypeError("DAG graph fixture is invalid")
    await appendFixture(server, dagFile, JSON.stringify(dagValue))
    await appendFixture(server, fixtureAgentPath(server, join(project.stateDir, "dag", "runs", "unsupported.json")), JSON.stringify({
      schemaVersion: 7,
      runId: "unsupported",
      rootSessionId: "qa-root-session",
      nodes: [],
      waves: [],
    }))
    await appendFixture(server, fixtureAgentPath(server, join(project.stateDir, "dag", "runs", "malformed.json")), "{ malformed")
    await appendFixture(server, fixtureAgentPath(server, join(project.stateDir, "dag", "runs", "oversized.json")),
      " ".repeat(512 * 1024 + 1))

    const projectThreadsResponse = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return url.pathname === "/api/v1/threads"
        && url.searchParams.get("projectId") === project.id
        && response.ok()
    })
    await page.goto(`${server.url}/graph`)
    await page.getByLabel("Project").selectOption(project.id)
    const projectThreads = await projectThreadsResponse
    const projectThreadsBody: unknown = await projectThreads.json()
    expect(isRecord(projectThreadsBody) && Array.isArray(projectThreadsBody["items"])
      ? projectThreadsBody["items"]
      : []).toEqual(expect.arrayContaining([
      expect.objectContaining({
        sessionId: project.ownerSessionId,
        controls: expect.arrayContaining(["send"]),
      }),
    ]))
    await expect(page.locator('[data-testid="graph-node"]')).toHaveCount(13, { timeout: 5_000 })
    await appendFixture(server, fixtureAgentPath(
      server,
      join(project.stateDir, "tasks", "qa-live-task.json"),
    ), JSON.stringify({
      task_id: "qa-live-task",
      parent_session_id: "qa-root-session",
      root_session_id: "qa-root-session",
      child_session_id: "session-qa-live-task",
      status: "running",
      created_at: "2026-11-27T08:02:00.000Z",
      name: "Live graph task",
    }))
    await advanceClock(page, server, 1_000)
    await expect(page.locator('[data-testid="graph-node"]')).toHaveCount(14, { timeout: 2_000 })
    await page.locator('[data-testid="graph-node"][data-node-id="qa-task-1"]').click()
    const unownedTaskTranscript = page.getByRole("dialog", { name: "Graph task 1" })
    await expect(unownedTaskTranscript).toBeVisible()
    await expect(unownedTaskTranscript.getByLabel("Message owning session")).toHaveCount(0)
    await page.getByRole("button", { name: "Close transcript" }).click()
    await page.locator('[data-testid="graph-node"][data-node-id="qa-task-0"]').click()
    const taskTranscript = page.getByRole("dialog", { name: "Graph task 0" })
    await expect(taskTranscript).toBeVisible()
    await expect(taskTranscript.getByLabel("Message owning session")).toBeVisible()
    await expect(taskTranscript.getByTestId("transcript-pane"))
      .toContainText("assistant: Child graph transcript.")
    await page.getByRole("button", { name: "Close transcript" }).click()

    await page.getByRole("button", { name: "DAG runs" }).click()
    await expect(page.getByTestId("unsupported-dag-notice"))
      .toContainText("Unsupported DAG format: 1 run has an unsupported schema version")
    await expect(page.getByTestId("unreadable-dag-notice"))
      .toContainText("2 records could not be read")
    await expect(page.getByRole("combobox", { name: "DAG run" })).toBeVisible()
    await expect(page.getByTestId("graph-run-counts")).toContainText("12 nodes")
    await expect(page.getByTestId("graph-run-counts")).toContainText("1 failed")
    await expect(page.locator(".graph-wave-band")).toHaveCount(3)
    await expect(page.locator('[data-testid="graph-node"]')).toHaveCount(12)
    await expectFocusedGraphReadable(page, 12)
    await page.getByRole("button", { name: /fit view/i }).click()
    await expectGraphFullyFitted(page, 12)
    await captureGraphFitView(page, server, "runs", captureDir)
    await expect(page.getByRole("heading", { name: "Diagnostics" })).toBeVisible()
    await expect(page.getByText("One node failed in the fixture.")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Amend history" })).toBeVisible()
    await expect(page.getByText("Generation 2")).toBeVisible()
    const prohibitedDagActions = /\b(?:start|cancel|retry)\b.*\bDAG\b|\bDAG\b.*\b(?:start|cancel|retry)\b/i
    await expect(page.getByRole("button", { name: prohibitedDagActions })).toHaveCount(0)
    await expect(page.getByRole("link", { name: prohibitedDagActions })).toHaveCount(0)

    await page.locator('[data-testid="graph-node"][data-node-id="dag-node-1"]').click()
    const dagTranscript = page.getByRole("dialog", { name: "Read inputs" })
    await expect(dagTranscript).toBeVisible()
    await expect(dagTranscript.getByLabel("Message owning session")).toBeVisible()
    await page.getByRole("button", { name: "Close transcript" }).click()

    const activeNode = page.locator('[data-testid="graph-node"][data-node-id="dag-node-1"]')
    await expect(activeNode).toContainText("Latest tool: read")
    await expect(activeNode).toContainText("Child graph transcript.")
    await expect(activeNode).toContainText("1 turns")
    await page.locator('[data-testid="graph-node"][data-node-id="dag-node-2"]').click()
    const unownedDagTranscript = page.getByRole("dialog", { name: "Parse manifest" })
    await expect(unownedDagTranscript.getByLabel("Message owning session")).toHaveCount(0)
    await page.getByRole("button", { name: "Close transcript" }).click()
    await page.locator('[data-testid="graph-node"][data-node-id="dag-node-1"]').click()
    await expect(dagTranscript.getByTestId("transcript-pane"))
      .toContainText("assistant: Child graph transcript.")
    await page.getByRole("button", { name: "Close transcript" }).click()

    await page.getByRole("button", { name: "Saved definitions" }).click()
    await expect(page.getByRole("heading", { name: "Saved graph fixture" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Read input, saved" })).toBeDisabled()

    await page.getByRole("button", { name: "DAG runs" }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    const picker = page.getByRole("combobox", { name: "DAG run" })
    const summary = page.getByTestId("graph-run-counts")
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme })
      const pageWidths = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }))
      expect(pageWidths.scroll).toBe(pageWidths.client)
      const pickerBounds = await picker.evaluate((element) => {
        const { left, right, width } = element.getBoundingClientRect()
        return { left, right, width }
      })
      expect(pickerBounds.left).toBeGreaterThanOrEqual(0)
      expect(pickerBounds.right).toBeLessThanOrEqual(390)
      expect(pickerBounds.width).toBeLessThanOrEqual(390)
      const summaryLayout = await summary.evaluate((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return {
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          lines: range.getClientRects().length,
        }
      })
      expect(summaryLayout.scrollWidth).toBeLessThanOrEqual(summaryLayout.clientWidth)
      expect(summaryLayout.lines).toBeGreaterThan(1)
    }

    await captureGraphSurface({ page, server, surface: "tasks", outDir: captureDir })
    await captureGraphSurface({ page, server, surface: "runs", outDir: captureDir })
    await captureGraphSurface({ page, server, surface: "definitions", outDir: captureDir })

    await verifyCompactGraphLayout(page, captureDir)
  } finally {
    await context.close()
  }
})
