import { join } from "node:path"
import { findChildSessionFiles, findRootSessionFile, readSessionHeader } from "@omo-daemonic/store"

const SAFE_ID = /^[A-Za-z0-9_-]+$/

export function isSafeId(value: string): boolean {
  return SAFE_ID.test(value)
}

/** The store-selected root session file, rejected when its header names another session. */
export function rootSessionFile(agentDir: string, sessionId: string): string | undefined {
  if (!isSafeId(sessionId)) return undefined
  const file = findRootSessionFile(agentDir, sessionId)
  if (file === undefined) return undefined
  const header = readSessionHeader(file)
  return header !== undefined && header.id !== sessionId ? undefined : file
}

/** A child task's session files as the viewer reads them: sorted by name, only the first and last when there are more than two. */
export function childSessionFiles(stateDir: string, taskId: string): readonly string[] {
  return isSafeId(taskId) ? findChildSessionFiles(stateDir, taskId) : []
}

export function taskEventLog(stateDir: string, taskId: string): string | undefined {
  return isSafeId(taskId) ? join(stateDir, "logs", `${taskId}.jsonl`) : undefined
}
