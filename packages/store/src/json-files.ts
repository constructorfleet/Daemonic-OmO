import { readFileSync, statSync } from "node:fs"

export type JsonRecordRead =
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "oversized" }
  | { readonly kind: "malformed" }
  | { readonly kind: "missing" }

/** Reads and parses one bounded JSON record, distinguishing absent and invalid data. */
export function readJsonRecord(path: string, maxBytes = Number.POSITIVE_INFINITY): JsonRecordRead {
  let size: number
  try {
    size = statSync(path).size
  } catch (error) {
    if (isMissing(error)) return { kind: "missing" }
    throw error
  }
  if (size > maxBytes) return { kind: "oversized" }
  try {
    return { kind: "value", value: JSON.parse(readFileSync(path, "utf8")) }
  } catch (error) {
    if (error instanceof SyntaxError) return { kind: "malformed" }
    if (isMissing(error)) return { kind: "missing" }
    throw error
  }
}

/** Stable metadata used to avoid reparsing unchanged on-disk records. */
export function fileSignature(path: string): string {
  try {
    const info = statSync(path)
    return `${info.ino}:${info.size}:${info.mtimeMs}`
  } catch (error) {
    if (isMissing(error)) return "missing"
    throw error
  }
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")
}
