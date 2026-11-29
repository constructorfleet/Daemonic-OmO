import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { mkdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { CONTRACT, parseThreadList } from "../../daemon/test/contract/harness"
import { followRunLink, projectDetails, readRun, record, registerProject, signIn } from "../e2e/run-e2e-helpers"
import { health, listedThreads, startLiveEnvironment, type LiveDaemon, type LiveEnvironment } from "../../daemon/test/live/support"

const LIVE_ENABLED = CONTRACT.live && CONTRACT.spend
const EVIDENCE = resolve(dirname(fileURLToPath(import.meta.url)), "../../../.omo/evidence/task-29-live")

test.describe.serial("live omo daemon", () => {
  test.describe.configure({ timeout: 600_000 })
  test.skip(!LIVE_ENABLED, "requires OMO_CONTRACT=1 and OMO_CONTRACT_SPEND=1")

  let live: LiveEnvironment | undefined
  let daemon: LiveDaemon | undefined
  let browser: Browser | undefined
  let context: BrowserContext | undefined
  let page: Page | undefined
  let projectId = ""
  let preservedThread = ""
  let preservedSessionId = ""

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    live = await startLiveEnvironment()
    daemon = await live.startDaemon()
    browser = await chromium.launch()
    const browserContext = await browser.newContext()
    context = browserContext
    page = await browserContext.newPage()
    await signIn(page, live.origin)
    await registerProject(page, live.project, "odm-qa-repo")
    const project = await projectDetails(page, live.origin, "odm-qa-repo")
    if (typeof project.id !== "string") throw new TypeError("live QA project registration omitted its id")
    projectId = project.id
  })

  test.afterAll(async () => {
    test.setTimeout(180_000)
    try {
      await context?.close()
      await live?.stop()
    } finally {
      await browser?.close()
    }
  })

  test("real run streams its marker, closes the thread and records audit", async () => {
    test.setTimeout(300_000)
    const browserPage = requirePage(page)
    const runId = await startLiveRun(browserPage, live!, "Reply with exactly: ODM-LIVE-OK")
    const runRow = browserPage.locator(`[data-testid="run-row"][data-run-id="${runId}"]`)
    await expect(runRow).toContainText("succeeded", { timeout: 180_000 })

    const run = await readRun(browserPage, live!.origin, runId)
    const threadId = run["threadId"]
    const sessionId = run["sessionId"]
    if (typeof threadId !== "string" || typeof sessionId !== "string") {
      throw new TypeError("live run did not return its thread and session ids")
    }
    preservedThread = threadId
    preservedSessionId = sessionId
    await browserPage.getByRole("link", { name: "Open transcript" }).click()
    await expect(browserPage.locator(".transcript-line--assistant").filter({ hasText: "ODM-LIVE-OK" }))
      .toBeVisible({ timeout: 30_000 })
    await captureEvidence(browserPage, "run-transcript")

    await browserPage.getByRole("button", { name: "Close thread" }).click()
    const closeDialog = browserPage.getByRole("alertdialog", { name: "Close this thread?" })
    await closeDialog.getByRole("button", { name: "Confirm close" }).click()
    await expect(browserPage.getByRole("region", { name: "Thread controls" }).getByRole("status"))
      .toContainText("closed")

    const threads = parseThreadList((await live!.runOmo(["thread", "list", "--json", "--all-scope"])).json)
    const closedThread = threads.find((thread) => thread.thread === threadId)
    expect(closedThread === undefined || closedThread.state === "inactive").toBe(true)

    const auditResponse = await browserPage.request.get(`${live!.origin}/api/v1/audit?runId=${encodeURIComponent(runId)}`)
    expect(auditResponse.status()).toBe(200)
    const audit = record(await auditResponse.json())
    const items = audit["items"]
    if (!Array.isArray(items)) throw new TypeError("audit response omitted its items")
    const actions = items
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
      .filter((item) => item["entityKind"] === "run" && item["entityId"] === runId)
      .map((item) => item["action"])
    expect(actions).toContain("run.spawn")
    expect(actions).toContain("thread.close")
  })

  test("kill switch closes two active runs, refuses launches and releases the hold", async () => {
    test.setTimeout(240_000)
    const browserPage = requirePage(page)
    const firstId = await startLiveRun(
      browserPage,
      live!,
      "Stay available and keep the session active until the user stops you.",
    )
    const secondId = await startLiveRun(
      browserPage,
      live!,
      "Stay available and keep the session active until the user stops you.",
    )
    await browserPage.goto(`${live!.origin}/runs`)
    await browserPage.getByRole("button", { name: "Kill switch" }).click()
    const confirmation = browserPage.getByRole("alertdialog", { name: "Stop your runs?" })
    await expect(confirmation).toContainText(firstId)
    await expect(confirmation).toContainText(secondId)
    await confirmation.getByRole("button", { name: "Stop runs" }).click()
    await expect(browserPage.getByTestId("spawn-hold-banner")).toBeVisible()
    for (const runId of [firstId, secondId]) {
      await expect(browserPage.locator(`[data-testid="run-row"][data-run-id="${runId}"]`))
        .toContainText("cancelled", { timeout: 30_000 })
    }
    await captureEvidence(browserPage, "kill-switch-held")

    await browserPage.goto(`${live!.origin}/projects`)
    await expect(browserPage.getByRole("button", { name: "New agent", exact: true })).toBeDisabled()
    const identity = record(await (await browserPage.request.get(`${live!.origin}/api/v1/me`)).json())
    if (typeof identity["csrfToken"] !== "string") throw new TypeError("live admin session omitted its CSRF token")
    const refused = await browserPage.request.post(
      `${live!.origin}/api/v1/projects/${encodeURIComponent(projectId)}/runs`,
      {
        headers: {
          Origin: live!.origin,
          "X-CSRF-Token": identity["csrfToken"],
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: { prompt: "This launch must be refused while the hold is active." },
      },
    )
    expect(refused.status()).toBe(409)
    await browserPage.getByTestId("kill-switch-release").click()
    await expect(browserPage.getByTestId("spawn-hold-banner")).toHaveCount(0)
    await expect(browserPage.getByRole("button", { name: "New agent", exact: true })).toBeEnabled()

    const audit = record(await (await browserPage.request.get(`${live!.origin}/api/v1/audit`)).json())
    const items = audit["items"]
    if (!Array.isArray(items)) throw new TypeError("audit response omitted its items")
    const actions = items
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
      .map((item) => item["action"])
    expect(actions).toContain("kill_switch.engage")
    expect(actions).toContain("run.cancel")
    expect(actions).toContain("kill_switch.release")
    await captureEvidence(browserPage, "kill-switch-released")
  })

  test("a run started after the omo host is stopped re-ensures the host and succeeds", async () => {
    test.setTimeout(300_000)
    const browserPage = requirePage(page)
    const stopped = await live!.runOmo(["daemon", "stop"])
    expect(stopped.exitCode).toBe(0)
    const runId = await startLiveRun(browserPage, live!, "Reply with exactly: ODM-HOST-RESTART-OK")
    try {
      await expect(browserPage.locator(`[data-testid="run-row"][data-run-id="${runId}"]`))
        .toContainText("succeeded", { timeout: 180_000 })
    } catch (error) {
      const run = await readRun(browserPage, live!.origin, runId)
      const threads = await listedThreads(live!)
      const sessionFile = typeof run === "object" && run !== null && "sessionFile" in run && typeof run.sessionFile === "string"
        ? run.sessionFile
        : null
      const sessionText = sessionFile === null ? "" : await readFile(sessionFile, "utf8")
      const entries: unknown[] = sessionText.trimEnd().split("\n").filter((line) => line.length > 0).map((line) => JSON.parse(line))
      const messages = entries.filter((entry) => typeof entry === "object" && entry !== null && "type" in entry && entry.type === "message")
      const customTypes = entries.map((entry) =>
        typeof entry === "object" && entry !== null && "customType" in entry ? String(entry.customType) : null).filter((kind) => kind !== null)
      const threadId = typeof run === "object" && run !== null && "threadId" in run && typeof run.threadId === "string" ? run.threadId : null
      const hostState = threadId === null ? null : await live!.runOmo(["host", "session", "state", threadId, "--json"])
      const tail = [`bytes=${Buffer.byteLength(sessionText)}`, `entries=${entries.length}`, `messages=${messages.length}`,
        `customTypes=${customTypes.join(",")}`, `hostState=${JSON.stringify(hostState).slice(0, 800)}`, ...messages.slice(-4).map((entry) => {
        if (typeof entry !== "object" || entry === null) return String(entry)
        const message = "message" in entry && typeof entry.message === "object" && entry.message !== null ? entry.message : {}
        return JSON.stringify({
          type: "type" in entry ? entry.type : undefined,
          role: "role" in message ? message.role : undefined,
          stopReason: "stopReason" in message ? message.stopReason : undefined,
          errorMessage: "errorMessage" in message ? message.errorMessage : undefined,
        })
      })]
      throw new Error(
        `post-restart run did not settle; sessionTail=${JSON.stringify(tail)}; run=${JSON.stringify(run)}; ` +
        `threads=${JSON.stringify(threads)}; daemon stderr=${daemon?.diagnostics() ?? ""}`,
        { cause: error },
      )
    }
    await browserPage.getByRole("link", { name: "Open transcript" }).click()
    await expect(browserPage.locator(".transcript-line--assistant").filter({ hasText: "ODM-HOST-RESTART-OK" }))
      .toBeVisible({ timeout: 30_000 })
  })

  test("interval schedule fires a loop with a worktree and task tree", async () => {
    test.setTimeout(300_000)
    const browserPage = requirePage(page)
    await browserPage.goto(`${live!.origin}/schedules`)
    await browserPage.getByLabel("Project", { exact: true }).selectOption(projectId)
    await browserPage.getByRole("button", { name: "Create schedule" }).first().click()
    await browserPage.getByLabel("Schedule name").fill("odm-qa-interval")
    await browserPage.getByLabel("Trigger type").selectOption("interval")
    await browserPage.getByLabel("Repeat every (minutes)").fill("60")
    await browserPage.getByLabel("Target type").selectOption("loop")
    await browserPage.getByLabel("Prompt").fill("Reply with exactly: ODM-LOOP-OK")
    await browserPage.getByLabel("Model").fill(CONTRACT.model)
    await browserPage.getByLabel("Maximum iterations").fill("1")
    const created = browserPage.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/projects/${projectId}/schedules`)
    await browserPage.getByRole("button", { name: "Create schedule" }).last().click()
    const scheduleResponse = await created
    expect(scheduleResponse.status()).toBe(201)
    const schedule = record(await scheduleResponse.json())
    if (typeof schedule["id"] !== "string") throw new TypeError("created schedule omitted its id")

    const fire = browserPage.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/schedules/${schedule["id"]}/fire`)
    await browserPage.getByRole("button", { name: "Fire now" }).click()
    const fireResponse = await fire
    expect(fireResponse.status()).toBe(201)
    const fireOutcome = record(await fireResponse.json())
    if (fireOutcome["kind"] === "skipped") {
      expect(record(fireOutcome["run"])["outcome"]).toMatchObject({ kind: "skipped", reason: "overlap" })
    } else expect(fireOutcome["kind"]).toBe("loop_started")
    const succeededScheduleRuns = browserPage.getByTestId("schedule-run").filter({ hasText: "succeeded" })
    try {
      await expect(succeededScheduleRuns.first()).toBeVisible({ timeout: 180_000 })
    } catch (error) {
      const [loopResponse, runResponse] = await Promise.all([
        browserPage.request.get(`${live!.origin}/api/v1/loops?projectId=${encodeURIComponent(projectId)}`),
        browserPage.request.get(`${live!.origin}/api/v1/runs?projectId=${encodeURIComponent(projectId)}`),
      ])
      const loopBody = record(await loopResponse.json())
      const runBody = record(await runResponse.json())
      const loopState = Array.isArray(loopBody["items"]) ? loopBody["items"].map((item) => {
        const loop = record(item)
        return {
          id: loop["id"],
          state: loop["state"],
          stopReason: loop["stopReason"],
          iteration: loop["iteration"],
          scheduleId: loop["scheduleId"],
          activeRunId: loop["activeRunId"],
          worktreePath: loop["worktreePath"],
        }
      }) : []
      const runState = Array.isArray(runBody["items"]) ? runBody["items"].map((item) => {
        const run = record(item)
        return {
          id: run["id"],
          state: run["state"],
          scheduleId: run["scheduleId"],
          loopId: run["loopId"],
          outcome: run["outcome"],
          errorDetail: run["errorDetail"],
          worktreePath: run["worktreePath"],
        }
      }) : []
      throw new Error(`${error instanceof Error ? error.message : String(error)}\n` +
        `loops=${JSON.stringify(loopState)}\nruns=${JSON.stringify(runState)}\n` +
        `daemon stderr=${daemon?.diagnostics() ?? ""}`)
    }

    const runsBody = record(await (await browserPage.request.get(
      `${live!.origin}/api/v1/runs?projectId=${encodeURIComponent(projectId)}`,
    )).json())
    if (!Array.isArray(runsBody["items"])) throw new TypeError("run list omitted its items")
    const run = runsBody["items"]
      .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
      .find((item) => {
        const outcome = item["outcome"]
        return item["scheduleId"] === schedule["id"] &&
          typeof item["loopId"] === "string" &&
          typeof outcome === "object" && outcome !== null && !Array.isArray(outcome) &&
          record(outcome)["kind"] === "succeeded"
      })
    if (run === undefined || typeof run["id"] !== "string" || typeof run["loopId"] !== "string") {
      throw new TypeError("fired schedule did not create a linked loop run")
    }
    expect(record(run["outcome"])["kind"]).toBe("succeeded")
    const details = await readRun(browserPage, live!.origin, run["id"])
    expect(typeof details["worktreePath"]).toBe("string")
    expect(typeof details["branch"]).toBe("string")
    await browserPage.goto(`${live!.origin}/loops?project=${encodeURIComponent(projectId)}&loop=${encodeURIComponent(run["loopId"])}`)
    await expect(browserPage.getByTestId("loop-iteration").first()).toBeVisible({ timeout: 30_000 })
    // One iteration ends `succeeded` when the model emits the done marker and `exhausted` when it does not.
    await expect(browserPage.getByRole("heading", { name: /^Loop · (succeeded|exhausted)$/ })).toBeVisible()
    await expect(browserPage.getByTestId("loop-iteration").first()).toContainText("closed")
    await captureEvidence(browserPage, "scheduled-loop")

    await browserPage.goto(`${live!.origin}/schedules`)
    await browserPage.getByLabel("Project", { exact: true }).selectOption(projectId)
    await browserPage.getByRole("button", { name: /odm-qa-interval/ }).click()
    const succeededRuns = browserPage.getByTestId("schedule-run").filter({ hasText: "succeeded" })
    const succeededBeforeManualFire = await succeededRuns.count()
    const manualFire = browserPage.waitForResponse((response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === `/api/v1/schedules/${schedule["id"]}/fire`)
    await browserPage.getByRole("button", { name: "Fire now" }).click()
    const manualFireResponse = await manualFire
    expect(manualFireResponse.status()).toBe(201)
    expect(record(await manualFireResponse.json())["kind"]).toBe("loop_started")
    await expect(succeededRuns).toHaveCount(succeededBeforeManualFire + 1, { timeout: 180_000 })
  })

  test("daemon restart changes incarnation and preserves the live transcript thread", async () => {
    test.setTimeout(180_000)
    const browserPage = requirePage(page)
    const threadId = preservedThread
    const sessionId = preservedSessionId
    if (threadId.length === 0 || sessionId.length === 0) {
      throw new TypeError("the live run did not record its thread and session ids")
    }
    await browserPage.goto(
      `${live!.origin}/sessions?project=${encodeURIComponent(projectId)}&session=${encodeURIComponent(sessionId)}&thread=${encodeURIComponent(threadId)}`,
    )
    await expect(browserPage.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
    await expect(browserPage.locator(".transcript-line--assistant").filter({ hasText: "ODM-LIVE-OK" })).toBeVisible()
    const before = await health(live!)
    await daemon?.stop()
    daemon = await live!.startDaemon()
    const after = await health(live!)
    expect(after["incarnation"]).not.toBe(before["incarnation"])
    expect((await listedThreads(live!)).some((thread) => thread["thread"] === threadId)).toBe(true)
    await browserPage.reload()
    await expect(browserPage.getByRole("heading", { name: "Main session", exact: true })).toBeVisible()
    await expect(browserPage.locator(".transcript-line--assistant").filter({ hasText: "ODM-LIVE-OK" })).toBeVisible()
    await captureEvidence(browserPage, "daemon-restarted")
  })
})

async function startLiveRun(page: Page, live: LiveEnvironment, prompt: string): Promise<string> {
  await page.goto(`${live.origin}/projects`)
  await page.getByRole("button", { name: "New agent", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "New agent in odm-qa-repo" })
  await dialog.getByLabel("Prompt").fill(prompt)
  await dialog.getByLabel("Model").fill(CONTRACT.model)
  await dialog.getByRole("button", { name: "Start agent" }).click()
  await expect(dialog.getByText("Run queued by the server.")).toBeVisible()
  return followRunLink(page)
}

async function captureEvidence(page: Page, name: string): Promise<void> {
  await mkdir(EVIDENCE, { recursive: true })
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: join(EVIDENCE, `${name}-${theme}-1440.png`), fullPage: false })
  }
}

function requirePage(page: Page | undefined): Page {
  if (page === undefined) throw new TypeError("live browser page was not initialized")
  return page
}
