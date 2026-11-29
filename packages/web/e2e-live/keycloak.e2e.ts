import { chromium, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { execFile } from "node:child_process"
import { mkdir } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import { CONTRACT } from "../../daemon/test/contract/harness"
import { followRunLink, projectDetails, record, registerProject } from "../e2e/run-e2e-helpers"

const execFileAsync = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const COMPOSE_FILE = resolve(HERE, "../../../compose.oidc.yaml")
const EVIDENCE = resolve(HERE, "../../../.omo/evidence/oidc-keycloak")
const ORIGIN = process.env.OMO_OIDC_ORIGIN ?? "https://omo.localhost:8443"
const ENABLED = process.env.OMO_OIDC_STACK === "1" && CONTRACT.spend

async function inDaemon(script: string): Promise<string> {
  const { stdout } = await execFileAsync("docker", ["compose", "-f", COMPOSE_FILE, "exec", "-T", "daemon", "sh", "-c", script])
  return stdout.trim()
}

async function keycloakSignIn(page: Page, username: string, password: string): Promise<void> {
  await page.goto(`${ORIGIN}/login`)
  await page.getByRole("link", { name: "Continue with your identity provider" }).click()
  await page.waitForURL((url) => url.hostname === "auth.localhost")
  await page.locator("#username").fill(username)
  await page.locator("#password").fill(password)
  await page.locator("#kc-login").click()
  await page.waitForURL((url) => url.origin === ORIGIN && url.pathname === "/")
}

async function me(page: Page): Promise<Record<string, unknown>> {
  const response = await page.request.get(`${ORIGIN}/api/v1/me`)
  expect(response.status()).toBe(200)
  return record(await response.json())
}

async function capture(page: Page, name: string): Promise<void> {
  await mkdir(EVIDENCE, { recursive: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: join(EVIDENCE, `${name}-1440.png`), fullPage: true })
}

test.describe.serial("Keycloak OIDC deployment", () => {
  test.skip(!ENABLED, "requires OMO_OIDC_STACK=1, OMO_CONTRACT=1, OMO_CONTRACT_SPEND=1 and `docker compose -f compose.oidc.yaml up`")

  let browser: Browser | undefined
  let alicePage: Page | undefined
  const contexts: BrowserContext[] = []
  const projectName = `kc-demo-${Date.now()}`

  test.beforeAll(async () => {
    browser = await chromium.launch()
  })

  test.afterAll(async () => {
    for (const context of contexts) await context.close()
    await browser?.close()
  })

  async function startAgent(page: Page, prompt: string): Promise<string> {
    await page.goto(`${ORIGIN}/projects`)
    const card = page.locator("article").filter({ has: page.getByRole("heading", { name: projectName, exact: true }) })
    await card.getByRole("button", { name: "New agent", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: `New agent in ${projectName}` })
    await dialog.getByLabel("Prompt").fill(prompt)
    await dialog.getByLabel("Model").fill(CONTRACT.model)
    await dialog.getByRole("button", { name: "Start agent" }).click()
    await expect(dialog.getByText("Run queued by the server.")).toBeVisible()
    return followRunLink(page)
  }

  async function signedIn(username: string, password: string): Promise<Page> {
    if (browser === undefined) throw new TypeError("browser was not launched")
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    contexts.push(context)
    const page = await context.newPage()
    await keycloakSignIn(page, username, password)
    return page
  }

  test("an omo-admins member signs in through Keycloak and runs a real provider turn", async () => {
    test.setTimeout(420_000)
    const page = await signedIn("alice", "alice-dev-password")
    alicePage = page
    const alice = await me(page)
    expect(record(alice["user"])["email"]).toBe("alice@example.test")
    expect(alice["role"]).toBe("admin")

    const cwd = `/var/lib/omo-daemonic/projects/${projectName}`
    await inDaemon(`mkdir -p ${cwd} && git -C ${cwd} init -q -b main && git -C ${cwd} -c user.name=odm -c user.email=odm@invalid commit -q --allow-empty -m init`)
    await page.goto(`${ORIGIN}/projects`)
    await registerProject(page, cwd, projectName)
    await projectDetails(page, ORIGIN, projectName)

    const runId = await startAgent(page, "Reply with exactly: ODM-KEYCLOAK-OK")
    await expect(page.locator(`[data-testid="run-row"][data-run-id="${runId}"]`)).toContainText("succeeded", { timeout: 300_000 })
    await page.getByRole("link", { name: "Open transcript" }).click()
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "ODM-KEYCLOAK-OK" })).toBeVisible({ timeout: 60_000 })
    await capture(page, "alice-transcript")
  })

  test("a second realm user signs in as a regular user with an isolated project list", async () => {
    test.setTimeout(120_000)
    const page = await signedIn("bob", "bob-dev-password")
    const bob = await me(page)
    expect(record(bob["user"])["email"]).toBe("bob@example.test")
    expect(bob["role"]).not.toBe("admin")

    const projects = record(await (await page.request.get(`${ORIGIN}/api/v1/projects`)).json())
    const items = projects["items"]
    if (!Array.isArray(items)) throw new TypeError("project list response omitted its items")
    expect(items.map((item) => record(item)["name"])).not.toContain(projectName)
    await page.goto(`${ORIGIN}/projects`)
    await capture(page, "bob-projects")
  })

  test("an omo schedule created by a real agent turn is listed and cancelled from the web", async () => {
    test.setTimeout(420_000)
    if (alicePage === undefined) throw new TypeError("the admin sign-in test did not run")
    const page = alicePage
    const marker = `ODM-SCHEDULED-PING-${Date.now()}`
    const runId = await startAgent(
      page,
      `Use the schedule_prompt tool to schedule the prompt "${marker}" to run once, six hours from now. Then reply with exactly: ODM-SCHEDULED`,
    )
    await expect(page.locator(`[data-testid="run-row"][data-run-id="${runId}"]`)).toContainText("succeeded", { timeout: 300_000 })

    await page.goto(`${ORIGIN}/omo-schedules`)
    const row = page.getByTestId("omo-schedule").filter({ hasText: marker })
    await expect(row).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/^Runners: \d+ live of \d+ records$/)).toBeVisible()
    await capture(page, "omo-schedule-listed")
    await row.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(page.getByTestId("omo-schedule-notice")).toContainText(`Cancelled schedule: ${marker}`)
    await expect(row).toHaveCount(0)

    const agentDir = record(record(await me(page))["user"])["agentDir"]
    if (typeof agentDir !== "string") throw new TypeError("/api/v1/me omitted the user's agent dir")
    const listed = JSON.parse(await inDaemon(`OMO_CODING_AGENT_DIR=${agentDir} omo schedule list --json`)) as {
      readonly jobs: readonly { readonly prompt?: string; readonly cancelled?: boolean; readonly state?: string }[]
    }
    const job = listed.jobs.find((entry) => JSON.stringify(entry).includes(marker))
    expect(job === undefined || job.cancelled === true || job.state === "cancelled").toBe(true)
    await capture(page, "omo-schedule-cancelled")
  })

  test("a DAG started by a real agent turn appears in the graph with both nodes", async () => {
    test.setTimeout(720_000)
    if (alicePage === undefined) throw new TypeError("the admin sign-in test did not run")
    const page = alicePage
    const dagName = `odm-dag-${Date.now()}`
    const runId = await startAgent(
      page,
      `Use the workflow tool to run a DAG named "${dagName}" with two nodes: node "alpha" with the prompt "Reply with exactly ALPHA-OK", ` +
        `and node "beta" that depends on "alpha" with the prompt "Reply with exactly BETA-OK". ` +
        "Wait until the workflow finishes, then reply with exactly: ODM-DAG-OK",
    )
    await expect(page.locator(`[data-testid="run-row"][data-run-id="${runId}"]`)).toContainText("succeeded", { timeout: 600_000 })

    await page.goto(`${ORIGIN}/graph`)
    const project = (await projectDetails(page, ORIGIN, projectName)).id
    await page.getByLabel("Project", { exact: true }).selectOption(project)
    await page.getByRole("button", { name: "DAG runs", exact: true }).click()
    const runPicker = page.getByLabel("DAG run", { exact: true })
    const option = runPicker.locator("option").filter({ hasText: dagName })
    await expect(option).toHaveCount(1, { timeout: 30_000 })
    await runPicker.selectOption({ value: (await option.getAttribute("value")) ?? "" })
    await expect(page.getByTestId("graph-run-counts")).toContainText("2 nodes")
    const canvas = page.getByTestId("graph-canvas")
    await canvas.scrollIntoViewIfNeeded()
    const frame = await canvas.locator(".react-flow").boundingBox()
    if (frame === null) throw new TypeError("graph flow viewport has no layout box")
    for (const id of ["alpha", "beta"]) {
      const node = page.locator(`[data-testid="graph-node"][data-node-id$="${id}"]`)
      await expect(node).toBeVisible()
      const box = await node.boundingBox()
      if (box === null) throw new TypeError(`graph node ${id} has no layout box`)
      // toBeVisible ignores clipping; the node must sit inside the React Flow box that clips it.
      expect(box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width && box.y + box.height <= frame.y + frame.height).toBe(true)
    }
    await mkdir(EVIDENCE, { recursive: true })
    await canvas.screenshot({ path: join(EVIDENCE, "dag-graph-canvas-1440.png") })
    await capture(page, "dag-graph")
  })
})
