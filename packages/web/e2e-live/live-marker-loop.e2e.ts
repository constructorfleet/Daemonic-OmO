import { chromium, expect, test, type Browser, type BrowserContext } from "@playwright/test"
import { readFile } from "node:fs/promises"

import { CONTRACT } from "../../daemon/test/contract/harness"
import { startLiveEnvironment, type LiveEnvironment } from "../../daemon/test/live/support"
import { followRunLink, projectDetails, readRun, record, registerProject, signIn } from "../e2e/run-e2e-helpers"

const LIVE_ENABLED = CONTRACT.live && CONTRACT.spend

test("live OIDC provider completes a two-iteration marker loop", async () => {
  test.skip(!LIVE_ENABLED, "requires OMO_CONTRACT=1 and OMO_CONTRACT_SPEND=1")
  test.setTimeout(600_000)
  let live: LiveEnvironment | undefined
  let browser: Browser | undefined
  let context: BrowserContext | undefined
  try {
    live = await startLiveEnvironment()
    await live.startDaemon()
    browser = await chromium.launch()
    context = await browser.newContext()
    const page = await context.newPage()
    await signIn(page, live.origin)
    await registerProject(page, live.project, "odm-qa-marker-loop")
    const project = await projectDetails(page, live.origin, "odm-qa-marker-loop")
    if (typeof project.id !== "string") throw new TypeError("live marker-loop project omitted its id")

    await page.goto(`${live.origin}/loops`)
    await page.getByLabel("Project", { exact: true }).selectOption(project.id)
    await page.getByRole("button", { name: "Create loop" }).first().click()
    await page.getByLabel("Prompt").fill(
      "This is a two-step marker test. Follow the loop iteration number in the instructions: on iteration 1 of 2, reply with only LOOP_CONTINUE; on iteration 2 of 2, reply with only LOOP_DONE. Copy the complete supplied marker line, including its nonce. Do not use tools or add any other text.",
    )
    await page.getByLabel("Model").fill(CONTRACT.model)
    await page.getByLabel("Done predicate").selectOption("marker")
    await page.getByLabel("Maximum iterations").fill("2")
    const created = page.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/projects/${project.id}/loops`)
    await page.getByRole("button", { name: "Create loop" }).last().click()
    const response = await created
    expect(response.status()).toBe(201)
    const loop = record(await response.json())
    if (typeof loop["id"] !== "string") throw new TypeError("created live loop omitted its id")

    await expect(page.getByRole("heading", { name: /Loop · (succeeded|exhausted|blocked|failed)/ }))
      .toBeVisible({ timeout: 300_000 })
    const details = record(await (await page.request.get(
      `${live.origin}/api/v1/loops/${encodeURIComponent(loop["id"])}`,
    )).json())
    const runList = record(await (await page.request.get(
      `${live.origin}/api/v1/runs?projectId=${encodeURIComponent(project.id)}`,
    )).json())
    if (!Array.isArray(runList["items"])) throw new TypeError("live loop run list omitted its items")
    const loopRuns = runList["items"]
      .filter((item): item is Record<string, unknown> =>
        typeof item === "object" && item !== null && !Array.isArray(item))
      .filter((run) => run["loopId"] === loop["id"])
    if (details["state"] !== "succeeded") {
      const transcripts: {
        readonly iteration: unknown
        readonly state: unknown
        readonly sessionFile: unknown
        readonly contents: string | null
      }[] = []
      for (const run of loopRuns) {
        if (typeof run["id"] !== "string") continue
        const runDetails = await readRun(page, live.origin, run["id"])
        const sessionFile = runDetails["sessionFile"]
        const contents = typeof sessionFile === "string" ? await readFile(sessionFile, "utf8") : null
        transcripts.push({
          iteration: run["iteration"],
          state: run["state"],
          sessionFile,
          contents: contents?.slice(-8_000) ?? null,
        })
      }
      throw new Error(
        `live marker loop ended ${String(details["state"])} at iteration ${String(details["iteration"])}; ` +
        `assistant transcripts=${JSON.stringify(transcripts)}`,
      )
    }
    expect(details).toMatchObject({ state: "succeeded", iteration: 2 })
    await expect(page.getByTestId("loop-iteration")).toHaveCount(2)
    await expect(page.getByText("Marker found", { exact: true })).toBeVisible()
    expect(loopRuns).toHaveLength(2)
    expect(loopRuns.every((run) => record(run["outcome"])["kind"] === "succeeded")).toBe(true)
  } finally {
    await context?.close()
    await live?.stop()
    await browser?.close()
  }
})

test("live OIDC controls steer an active provider thread", async () => {
  test.skip(!LIVE_ENABLED, "requires OMO_CONTRACT=1 and OMO_CONTRACT_SPEND=1")
  test.setTimeout(600_000)
  let live: LiveEnvironment | undefined
  let browser: Browser | undefined
  let context: BrowserContext | undefined
  try {
    live = await startLiveEnvironment()
    await live.startDaemon()
    browser = await chromium.launch()
    context = await browser.newContext()
    const page = await context.newPage()
    await signIn(page, live.origin)
    await registerProject(page, live.project, "odm-qa-steer")
    const project = await projectDetails(page, live.origin, "odm-qa-steer")
    if (typeof project.id !== "string") throw new TypeError("live steer project omitted its id")

    await page.goto(`${live.origin}/projects`)
    await page.getByRole("button", { name: "New agent", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "New agent in odm-qa-steer" })
    await dialog.getByLabel("Prompt").fill("Stay available and keep the session active until the user sends a steer instruction.")
    await dialog.getByLabel("Model").fill(CONTRACT.model)
    await dialog.getByRole("button", { name: "Start agent" }).click()
    await expect(dialog.getByText("Run queued by the server.")).toBeVisible()
    const runId = await followRunLink(page)
    await expect(page.locator(`[data-testid="run-row"][data-run-id="${runId}"]`))
      .toContainText("active", { timeout: 90_000 })

    const run = await readRun(page, live.origin, runId)
    const threadId = run["threadId"]
    const sessionId = run["sessionId"]
    if (typeof threadId !== "string" || typeof sessionId !== "string") {
      throw new TypeError("active live run omitted its thread or session id")
    }
    await page.goto(
      `${live.origin}/sessions?project=${encodeURIComponent(project.id)}&session=${encodeURIComponent(sessionId)}&thread=${encodeURIComponent(threadId)}`,
    )
    await expect(page.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
    const controls = page.getByRole("region", { name: "Thread controls" })
    await expect(controls).toBeVisible()
    await page.getByLabel("Delivery mode").selectOption("steer")
    await page.getByLabel("Message").fill("Reply with exactly: ODM-STEER-OK")
    await page.getByRole("button", { name: "Send message" }).click()
    await expect(controls.getByRole("status")).toContainText("Message accepted")
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "ODM-STEER-OK" }))
      .toBeVisible({ timeout: 120_000 })
  } finally {
    await context?.close()
    await live?.stop()
    await browser?.close()
  }
})
