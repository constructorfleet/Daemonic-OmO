import { readdirSync, statSync } from "node:fs"
import { join } from "node:path"

import { isMissing, readJsonRecord } from "./json-files.js"

interface Cached<T> {
  readonly size: number
  readonly mtimeMs: number
  readonly value: T | undefined
}

export interface RecordScan<T> {
  readonly values: readonly T[]
  readonly invalid: number
}

/** Cached scan of bounded JSON records in one directory. */
export class RecordDirectory<T> {
  #cache = new Map<string, Cached<T>>()

  constructor(readonly directory: string, readonly decode: (value: unknown) => T | undefined, readonly maxBytes: number) {}

  scan(): RecordScan<T> {
    let names: string[]
    try {
      names = readdirSync(this.directory).filter((name) => name.endsWith(".json")).sort()
    } catch (error) {
      if (!isMissing(error)) throw error
      this.#cache = new Map()
      return { values: [], invalid: 0 }
    }
    const next = new Map<string, Cached<T>>()
    for (const name of names) {
      const path = join(this.directory, name)
      let info: ReturnType<typeof statSync>
      try {
        info = statSync(path)
      } catch (error) {
        if (isMissing(error)) continue
        throw error
      }
      const cached = this.#cache.get(name)
      const fresh = cached !== undefined && cached.size === info.size && cached.mtimeMs === info.mtimeMs
      next.set(name, fresh ? cached : { size: info.size, mtimeMs: info.mtimeMs, value: this.#read(path) })
    }
    this.#cache = next
    const values = [...next.values()].flatMap((entry) => entry.value === undefined ? [] : [entry.value])
    return { values, invalid: next.size - values.length }
  }

  #read(path: string): T | undefined {
    const record = readJsonRecord(path, this.maxBytes)
    return record.kind === "value" ? this.decode(record.value) : undefined
  }
}
