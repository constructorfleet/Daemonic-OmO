import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import { finished } from "node:stream/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test, type BrowserContext, type Page } from "@playwright/test"

const E2E_DIR = dirname(fileURLToPath(import.meta.url))

type ServerInfo = {
  readonly url: string
  readonly home: string
  readonly issuer: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function parseServerInfo(line: string): ServerInfo {
  const value: unknown = JSON.parse(line)
  if (!isRecord(value) || typeof value["url"] !== "string" ||
    typeof value["home"] !== "string" || typeof value["issuer"] !== "string") {
    throw new TypeError("e2e daemon did not print a valid ready record")
  }
  return { url: value["url"], home: value["home"], issuer: value["issuer"] }
}

let server: ServerInfo | undefined
let serverProcess: ReturnType<typeof spawn> | undefined
let outputClosed: Promise<void> | undefined

async function startServer(): Promise<ServerInfo> {
  const root = resolve(E2E_DIR, "../../..")
  const child = spawn(resolve(root, "scripts/bun"), [
    resolve(E2E_DIR, "../../daemon/test/support/e2e-server.ts"),
    "--port", "0",
    "--staticDir", resolve(E2E_DIR, "../dist"),
    "--sub", "e2e-admin",
  ], {
    cwd: root,
    env: { ...process.env, GIT_MASTER: "1", OMO_DAEMONIC_E2E: "1" },
    stdio: ["ignore", "pipe", "ignore"],
  })
  serverProcess = child
  const stdout = child.stdout
  if (stdout === null) throw new Error("e2e daemon stdout was not piped")
  outputClosed = finished(stdout)
  const lines = createInterface({ input: stdout })
  for await (const line of lines) return parseServerInfo(line)
  throw new Error(`e2e daemon exited before readiness with code ${child.exitCode}`)
}

async function closeServer(): Promise<void> {
  const child = serverProcess
  const closed = outputClosed
  serverProcess = undefined
  outputClosed = undefined
  if (child === undefined || closed === undefined || child.exitCode !== null) return
  child.kill("SIGTERM")
  await closed
}

async function signIn(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/login`)
  await page.getByRole("link", { name: "Continue with your identity provider" }).click()
  await page.waitForURL((url) => url.origin === origin && url.pathname === "/")
  await page.goto(`${origin}/projects`)
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible()
}

async function setPageOwnerScroll(page: Page, width: number, position: "top" | "end"): Promise<void> {
  await page.evaluate(({ compact, position: scrollPosition }) => {
    const owner = compact
      ? document.scrollingElement
      : document.querySelector<HTMLElement>("main.workspace__content")
    if (!(owner instanceof HTMLElement)) throw new TypeError("the page scroll owner is missing")
    owner.scrollTop = scrollPosition === "top" ? 0 : owner.scrollHeight
  }, { compact: width < 768, position })
}

async function provision(
  page: Page,
  issuer: string,
  sub: string,
  email: string,
  agentDir: string,
): Promise<void> {
  await page.getByLabel("Identity provider issuer").fill(issuer)
  await page.getByLabel("Subject").fill(sub)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Agent directory").last().fill(agentDir)
  await page.getByTestId("admin-provision").click()
  await expect(page.getByText("User provisioned. Provider login must be completed on this machine.")).toBeVisible()
  await expect(page.getByRole("row").filter({ hasText: email })).toBeVisible()
}

test.beforeAll(async () => {
  server = await startServer()
})

test.afterAll(async () => {
  await closeServer()
})

test("admin manages users and members can update only their own settings", async ({ browser }) => {
  const current = server
  if (current === undefined) throw new Error("e2e daemon did not start")
  const evidenceDir = process.env["RUN_TMP"]
  if (evidenceDir === undefined) throw new Error("RUN_TMP must name the browser evidence directory")
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  let memberContext: BrowserContext | undefined
  try {
    const adminPage = await adminContext.newPage()
    await signIn(adminPage, current.url)
    await adminPage.getByTestId("nav-settings").waitFor()
    await adminPage.getByTestId("nav-admin").click()
    await expect(adminPage.getByTestId("admin-page")).toBeVisible()
    await expect(adminPage.getByTestId("admin-users")).toBeVisible()
    await expect(adminPage.getByTestId("admin-compat")).toBeVisible()
    await expect(adminPage.getByRole("heading", { name: "Daemon compatibility" })).toBeVisible()
    await expect(adminPage.getByTestId("admin-compat-row").first()).toBeVisible()
    await adminPage.emulateMedia({ colorScheme: "light" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-1440-light.png"), fullPage: true })
    await adminPage.emulateMedia({ colorScheme: "dark" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-1440-dark.png"), fullPage: true })
    await setPageOwnerScroll(adminPage, 1440, "end")
    await adminPage.screenshot({ path: join(evidenceDir, "admin-1440-end-dark.png") })
    await setPageOwnerScroll(adminPage, 1440, "top")
    await adminPage.setViewportSize({ width: 1920, height: 1080 })
    await adminPage.emulateMedia({ colorScheme: "light" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-1920-light.png"), fullPage: true })
    await adminPage.emulateMedia({ colorScheme: "dark" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-1920-dark.png"), fullPage: true })
    await adminPage.setViewportSize({ width: 390, height: 844 })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-390-dark.png"), fullPage: true })
    await adminPage.emulateMedia({ colorScheme: "light" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-390-light.png"), fullPage: true })
    await adminPage.emulateMedia({ colorScheme: "dark" })
    await setPageOwnerScroll(adminPage, 390, "end")
    await adminPage.screenshot({ path: join(evidenceDir, "admin-390-end-dark.png") })
    await setPageOwnerScroll(adminPage, 390, "top")
    await adminPage.setViewportSize({ width: 1440, height: 900 })
    await adminPage.emulateMedia({ colorScheme: "no-preference" })

    const agentDir = join(current.home, "agents", "browser-user")
    await provision(
      adminPage,
      current.issuer,
      "browser-user",
      "browser-user@example.test",
      agentDir,
    )
    const usersResponse = await adminPage.request.get(`${current.url}/api/v1/admin/users`)
    const usersBody: unknown = await usersResponse.json()
    if (!isRecord(usersBody) || !Array.isArray(usersBody["items"])) throw new TypeError("admin users response is invalid")
    const provisioned = usersBody["items"].find((item) =>
      isRecord(item) && item["email"] === "browser-user@example.test")
    if (!isRecord(provisioned) || typeof provisioned["id"] !== "string") {
      throw new TypeError("provisioned user was not listed")
    }
    const userId = provisioned["id"]
    await adminPage.getByTestId(`admin-role-${userId}`).selectOption("admin")
    await adminPage.getByTestId(`admin-roots-${userId}`).fill("/projects/one")
    await adminPage.getByTestId(`admin-user-save-${userId}`).click()
    await expect(adminPage.getByTestId(`admin-user-${userId}`)).toContainText("admin")
    const updatedAgentDir = join(current.home, "agents", "browser-user-updated")
    await adminPage.getByTestId(`admin-agent-dir-${userId}`).fill(updatedAgentDir)
    await adminPage.getByTestId(`admin-user-save-${userId}`).click()
    await expect(adminPage.getByTestId("admin-agent-dir-dialog")).toBeVisible()
    await expect(adminPage.getByTestId("admin-provider-login-command"))
      .toHaveText(`OMO_CODING_AGENT_DIR="${updatedAgentDir}" omo auth login`)
    await adminPage.emulateMedia({ colorScheme: "light" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-agent-dir-confirm-light.png") })
    await adminPage.emulateMedia({ colorScheme: "dark" })
    await adminPage.screenshot({ path: join(evidenceDir, "admin-agent-dir-confirm-dark.png") })
    await adminPage.getByTestId("admin-agent-dir-confirm").click()
    await expect(adminPage.getByTestId("admin-agent-dir-dialog")).toBeHidden()
    const updatedUsers = await adminPage.request.get(`${current.url}/api/v1/admin/users`)
    const updatedBody: unknown = await updatedUsers.json()
    if (!isRecord(updatedBody) || !Array.isArray(updatedBody["items"])) {
      throw new TypeError("updated admin users response is invalid")
    }
    const updatedUser = updatedBody["items"].find((item) => isRecord(item) && item["id"] === userId)
    expect(isRecord(updatedUser) ? updatedUser["allowedRoots"] : null).toEqual(["/projects/one"])
    expect(isRecord(updatedUser) ? updatedUser["agentDir"] : null).toBe(updatedAgentDir)

    const memberEmail = "browser-member@example.test"
    await provision(adminPage, current.issuer, "browser-member", memberEmail, join(current.home, "agents", "browser-member"))
    const memberReady = await adminPage.request.post(`${current.url}/__test/identity`, {
      data: { sub: "browser-member", email: memberEmail, name: "Browser member" },
    })
    expect(memberReady.status()).toBe(204)
    memberContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const memberPage = await memberContext.newPage()
    await signIn(memberPage, current.url)
    await memberPage.getByTestId("nav-settings").click()
    await expect(memberPage.getByTestId("settings-page")).toBeVisible()
    await memberPage.getByTestId("settings-readBytes").waitFor()
    await memberPage.emulateMedia({ colorScheme: "light" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-390-light.png"), fullPage: true })
    await memberPage.emulateMedia({ colorScheme: "dark" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-390-dark.png"), fullPage: true })
    await setPageOwnerScroll(memberPage, 390, "end")
    await memberPage.screenshot({ path: join(evidenceDir, "settings-390-end-dark.png") })
    await setPageOwnerScroll(memberPage, 390, "top")
    await memberPage.setViewportSize({ width: 1440, height: 900 })
    await memberPage.emulateMedia({ colorScheme: "light" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-1440-light.png"), fullPage: true })
    await memberPage.emulateMedia({ colorScheme: "dark" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-1440-dark.png"), fullPage: true })
    await setPageOwnerScroll(memberPage, 1440, "end")
    await memberPage.screenshot({ path: join(evidenceDir, "settings-1440-end-dark.png") })
    await setPageOwnerScroll(memberPage, 1440, "top")
    await memberPage.setViewportSize({ width: 1920, height: 1080 })
    await memberPage.emulateMedia({ colorScheme: "light" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-1920-light.png"), fullPage: true })
    await memberPage.emulateMedia({ colorScheme: "dark" })
    await memberPage.screenshot({ path: join(evidenceDir, "settings-1920-dark.png"), fullPage: true })
    await memberPage.setViewportSize({ width: 390, height: 844 })
    await memberPage.emulateMedia({ colorScheme: "no-preference" })
    await memberPage.getByRole("spinbutton", { name: "Session read budget in bytes" }).fill("131072")
    await memberPage.getByTestId("settings-save").click()
    await expect(memberPage.getByText("Settings saved")).toBeVisible()
    console.log(`Todo 25 browser captures: ${evidenceDir}`)
    await memberPage.getByTestId("nav-sessions").click()
    await expect(memberPage.getByLabel("Read budget")).toHaveValue("131072")

    const identityResponse = await memberPage.request.get(`${current.url}/api/v1/me`)
    const identity: unknown = await identityResponse.json()
    if (!isRecord(identity) || typeof identity["csrfToken"] !== "string") {
      throw new TypeError("member identity has no CSRF token")
    }
    const forbidden = await memberPage.request.patch(`${current.url}/api/v1/admin/users/${userId}`, {
      headers: {
        Origin: current.url,
        "X-CSRF-Token": identity["csrfToken"],
        "Idempotency-Key": crypto.randomUUID(),
      },
      data: { role: "member" },
    })
    expect(forbidden.status()).toBe(403)
    const error: unknown = await forbidden.json()
    expect(isRecord(error) && isRecord(error["error"]) ? error["error"]["code"] : null).toBe("forbidden")
  } finally {
    await memberContext?.close()
    await adminContext.close()
  }
})
