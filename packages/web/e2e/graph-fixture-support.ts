import { realpath, rm } from "node:fs/promises"
import { join } from "node:path"
import type { Page } from "@playwright/test"
import {
  advanceClock,
  appendFixture,
  createSessionFixtures,
  fixtureAgentPath,
  signIn,
} from "./session-parity-support"
import type { ParityServer } from "./session-parity-support"

const projectDirectories: string[] = []

export type SeedGraphTasksOptions = {
  readonly page: Page
  readonly server: ParityServer
  readonly count: number
  readonly sendOwner?: boolean
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export async function seedGraphTasks({
  page,
  server,
  count,
  sendOwner = false,
}: SeedGraphTasksOptions) {
  await signIn(page, server.url)
  const { project, sessionPath } = await createSessionFixtures(page, server)
  projectDirectories.push(project.cwd)
  let ownerSessionId: string | undefined
  if (sendOwner) {
    const response = await page.request.post(`${server.url}/__test/gateway/threads`, {
      data: { name: "Graph fixture owner", cwd: await realpath(project.cwd), controls: ["send"] },
    })
    const owner: unknown = await response.json()
    if (!response.ok() || !isRecord(owner) || typeof owner["thread"] !== "string") {
      throw new TypeError("Graph fixture owner thread could not be seeded")
    }
    ownerSessionId = `session-${owner["thread"]}`
  }
  await appendFixture(server, sessionPath, JSON.stringify({
    type: "message",
    id: "graph-root-turn",
    message: { role: "assistant", content: [{ type: "text", text: "Root graph transcript." }] },
  }))

  const records = Array.from({ length: count }, (_, index) => {
    const taskId = `qa-task-${index}`
    return {
      path: fixtureAgentPath(server, join(project.stateDir, "tasks", `${taskId}.json`)),
      line: JSON.stringify({
        task_id: taskId,
        parent_session_id: "qa-root-session",
        root_session_id: "qa-root-session",
        child_session_id: index === 0 && ownerSessionId !== undefined
          ? ownerSessionId
          : `session-${taskId}`,
        status: index === 5 ? "failed" : index < 12 ? "completed" : "running",
        created_at: "2026-11-27T08:00:00.000Z",
        started_at: "2026-11-27T08:00:00.000Z",
        terminal_at: index < 12 ? "2026-11-27T08:01:00.000Z" : undefined,
        name: `Graph task ${index}`,
        model: "fixture-model",
      }),
    }
  })
  await Promise.all(records.map(({ path, line }) => appendFixture(server, path, line)))
  await appendFixture(server, fixtureAgentPath(
    server,
    join(project.stateDir, "children", "qa-task-0", "sessions", "qa-task-0", "2026-11-27T08-00-00-000Z_child.jsonl"),
  ), JSON.stringify({
    type: "message",
    id: "graph-child-turn",
    message: {
      role: "assistant",
      content: [
        { type: "text", text: "Child graph transcript." },
        { type: "toolCall", id: "graph-child-read", name: "read", arguments: { path: "fixture.md" } },
      ],
    },
  }))
  await advanceClock(page, server, 1_000)
  return {
    ...project,
    ...(ownerSessionId === undefined ? {} : { ownerSessionId }),
  }
}

export async function cleanupGraphFixtures(): Promise<void> {
  for (const cwd of projectDirectories.splice(0)) await rm(cwd, { recursive: true, force: true })
}
