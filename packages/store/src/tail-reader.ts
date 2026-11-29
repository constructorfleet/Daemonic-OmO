import { closeSync, fstatSync, openSync } from "node:fs"

import { JsonlCursor, readRange } from "./jsonl-cursor.js"

const DEFAULT_BOOTSTRAP_BYTES = 4 * 1024 * 1024

export type FileCursorReset = "rotated" | "truncated" | "missing"
export type FileCursorUpdate = {
  readonly lines: readonly string[]
  readonly reset?: FileCursorReset
  readonly oversizedLines: number
  readonly gone: boolean
}

type CursorOptions = {
  readonly bootstrapBytes?: number
  readonly maxLineBytes?: number
}

/** Compatibility adapter for store readers that need text lines only. */
export class FileCursor {
  readonly #cursor: JsonlCursor

  constructor(readonly path: string, options: CursorOptions = {}) {
    this.#cursor = new JsonlCursor(path, options.bootstrapBytes ?? DEFAULT_BOOTSTRAP_BYTES, options.maxLineBytes)
  }

  read(): FileCursorUpdate {
    const update = this.#cursor.read()
    return {
      lines: update.lines.map((line) => line.text),
      ...(update.reset === undefined ? {} : { reset: update.reset }),
      oversizedLines: update.oversizedLines,
      gone: update.gone,
    }
  }
}

export function readTailWindow(path: string, maxBytes = DEFAULT_BOOTSTRAP_BYTES): string {
  const descriptor = openSync(path, "r")
  try {
    const size = fstatSync(descriptor).size
    const start = Math.max(0, size - maxBytes)
    const text = readRange(descriptor, start, size).toString("utf8")
    const firstNewline = start > 0 ? text.indexOf("\n") : -1
    const aligned = firstNewline < 0 && start > 0 ? "" : firstNewline >= 0 ? text.slice(firstNewline + 1) : text
    const lastNewline = aligned.lastIndexOf("\n")
    return lastNewline < 0 ? "" : aligned.slice(0, lastNewline + 1)
  } finally {
    closeSync(descriptor)
  }
}
