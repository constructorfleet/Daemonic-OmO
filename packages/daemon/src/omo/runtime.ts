import { accessSync, constants } from "node:fs"
import { homedir, tmpdir, userInfo } from "node:os"
import { delimiter, join } from "node:path"

import type { Env } from "../config/types"

/** The only parent variables an omo child sees, plus `OMO_CODING_AGENT_DIR`. */
export const OMO_CHILD_ENV_KEYS = ["PATH", "HOME", "USER", "LANG", "TMPDIR"] as const

const PRIVATE_RUNTIME_MARKER = "/.omo-daemonic/runtime/"

/**
 * Builds the environment of every omo child (bridge, `omo daemon run`, `omo host session ...`). PATH drops the
 * daemon's private Bun so omo's launcher never selects it, and gains `~/.bun/bin` and `/opt/homebrew/bin`, the
 * directories omo's own LaunchAgent uses. `passEnv` names (`omo.passEnv`) are copied first, so they never
 * override the allowlisted keys.
 */
export function omoChildEnv(base: Env, agentDir: string, passEnv: readonly string[] = []): Readonly<Record<string, string>> {
  const passed = Object.fromEntries(passEnv.flatMap((name) => {
    const value = base[name]
    return value === undefined ? [] : [[name, value]]
  }))
  const home = base.HOME ?? homedir()
  const inherited = (base.PATH ?? "").split(delimiter).filter((entry) => entry.length > 0 && !entry.includes(PRIVATE_RUNTIME_MARKER))
  const path = [...new Set([...inherited, join(home, ".bun", "bin"), "/opt/homebrew/bin"])]
  return {
    ...passed,
    PATH: path.join(delimiter),
    HOME: home,
    USER: base.USER ?? userInfo().username,
    LANG: base.LANG ?? "en_US.UTF-8",
    TMPDIR: base.TMPDIR ?? tmpdir(),
    OMO_CODING_AGENT_DIR: agentDir,
  }
}

export interface BridgeRuntime {
  readonly path: string
  readonly kind: "bun" | "node"
}

/**
 * omo's launcher prefers its configured Bun install, then `~/.bun/bin/bun`, `bun` on PATH, then `node`.
 * The child receives only the allowlisted parent variables, so its launcher uses `~/.bun/bin/bun` when available.
 */
export function selectBridgeRuntime(env: Readonly<Record<string, string>>): BridgeRuntime | null {
  const home = env.HOME ?? homedir()
  const bunHome = join(home, ".bun", "bin", "bun")
  if (isExecutable(bunHome)) return { path: bunHome, kind: "bun" }
  const bun = Bun.which("bun", { PATH: env.PATH ?? "" })
  if (bun !== null) return { path: bun, kind: "bun" }
  const node = Bun.which("node", { PATH: env.PATH ?? "" })
  return node === null ? null : { path: node, kind: "node" }
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}
