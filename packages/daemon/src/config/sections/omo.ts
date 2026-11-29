import type { Reader } from "../reader"
import type { OmoConfig } from "../types"

export function readOmo(
  reader: Reader,
  raw: Record<string, unknown>,
  fallback: OmoConfig,
): OmoConfig {
  const bin = reader.binPath("omo.bin", raw.bin, fallback.bin)
  if (bin.trim().length === 0) {
    reader.issue("omo.bin", "must be a non-empty command or path")
  }
  const passEnv = reader.stringArray("omo.passEnv", raw.passEnv, [])
  for (const name of passEnv) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) reader.issue("omo.passEnv", `"${name}" is not an environment variable name`)
  }
  return {
    bin,
    passEnv,
    pluginRoot: reader.absolutePath(
      "omo.pluginRoot",
      raw.pluginRoot,
      fallback.pluginRoot,
      "point it at <omo-ai>/plugin",
    ),
  }
}
