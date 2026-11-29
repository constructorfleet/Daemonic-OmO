import { expect, test } from "@playwright/test"
import {
  createGitProject,
  registerProject,
  registeredProjectStateDir,
  removeProject,
  seedGatewayThread,
  seedRootSession,
  signIn,
  startAutomationServer,
} from "./automation-e2e-support"

test("Gateway thread links select their session root and expose matching controls", async ({ browser }) => {
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const stateDir = await registeredProjectStateDir(page, server.url, projectId)
    const gatewayThread = await seedGatewayThread(page, server.url, { cwd, name: "linked run" })
    const missingRootThread = await seedGatewayThread(page, server.url, { cwd, name: "missing root run" })
    const sessionId = `session-${gatewayThread}`
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: sessionId,
      transcript: "GATEWAY_ALIAS_TRANSCRIPT",
    })
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: gatewayThread,
      transcript: "EXACT_SESSION_TRANSCRIPT",
    })
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: "same-project-other-session",
      transcript: "UNRELATED_SESSION_TRANSCRIPT",
    })
    await seedRootSession(server, {
      cwd,
      stateDir,
      thread: missingRootThread,
      transcript: "THREAD_ID_DECOY_TRANSCRIPT",
    })

    await page.goto(`${server.url}/sessions?projectId=${projectId}&session=${gatewayThread}`)

    await expect(page.getByLabel("Project", { exact: true })).toHaveValue(projectId)
    await expect(page.locator(".sessions-tree__main[aria-current='true']")).toContainText(gatewayThread.slice(0, 12))
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "EXACT_SESSION_TRANSCRIPT" })).toBeVisible()
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "GATEWAY_ALIAS_TRANSCRIPT" })).toHaveCount(0)
    await expect(page.getByTestId("thread-controls")).toHaveCount(0)

    await page.goto(`${server.url}/sessions?projectId=${projectId}&thread=${gatewayThread}`)

    await expect(page.getByLabel("Project", { exact: true })).toHaveValue(projectId)
    await expect(page.locator(".sessions-tree__main[aria-current='true']")).toContainText(sessionId.slice(0, 12))
    const otherSession = page.getByRole("button", { name: /Main same-project/ })
    await expect(otherSession).toHaveAttribute("data-selected", "false")
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "GATEWAY_ALIAS_TRANSCRIPT" })).toBeVisible()
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "EXACT_SESSION_TRANSCRIPT" })).toHaveCount(0)
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "UNRELATED_SESSION_TRANSCRIPT" })).toHaveCount(0)
    await expect(page.getByTestId("thread-controls")).toBeVisible()
    await page.getByRole("button", { name: "Close thread" }).click()
    await expect(page.getByRole("button", { name: "Confirm close" })).toBeVisible()
    await page.getByRole("button", { name: "Confirm close" }).click()
    await expect(page.getByRole("status").filter({ hasText: "Thread closed." })).toBeVisible()

    await page.goto(`${server.url}/sessions?projectId=${projectId}&thread=${missingRootThread}`)
    await expect(page.getByTestId("session-not-found"))
      .toHaveText(`Thread ${missingRootThread} has no session root in Todo 24 project.`)
    await expect(page.locator(".sessions-tree__main[aria-current='true']")).toHaveCount(0)
    await expect(page.getByTestId("thread-controls")).toHaveCount(0)
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "UNRELATED_SESSION_TRANSCRIPT" })).toHaveCount(0)
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "THREAD_ID_DECOY_TRANSCRIPT" })).toHaveCount(0)
  } finally {
    await context.close()
    await server.stop()
    await removeProject(cwd)
  }
})

test("a linked root session opens when its project task tree is empty", async ({ browser }) => {
  const server = await startAutomationServer()
  const cwd = await createGitProject(server)
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await context.newPage()
    await server.advanceClock(0)
    await signIn(page, server.url)
    const projectId = await registerProject(page, server.url, cwd)
    const sessionId = "run-only-session"
    const file = `sessions/run-only/2026-11-29T00-00-00-000Z_${sessionId}.jsonl`
    await server.appendFixture(file, `${JSON.stringify({ type: "session", version: 3, id: sessionId, cwd })}\n`)
    await server.appendFixture(file, `${JSON.stringify({
      type: "message",
      id: "run-only-transcript",
      message: { role: "assistant", content: [{ type: "text", text: "RUN_ONLY_TRANSCRIPT" }] },
    })}\n`)

    await page.goto(`${server.url}/sessions?projectId=${projectId}&session=${sessionId}`)

    await expect(page.locator(".sessions-tree__main[aria-current='true']"))
      .toContainText(sessionId.slice(0, 12))
    await expect(page.locator(".transcript-line--assistant").filter({ hasText: "RUN_ONLY_TRANSCRIPT" })).toBeVisible()
    await expect(page.getByTestId("session-not-found")).toHaveCount(0)
  } finally {
    await context.close()
    await server.stop()
    await removeProject(cwd)
  }
})
