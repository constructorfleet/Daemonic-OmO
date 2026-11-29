import { afterEach, expect, test } from "bun:test"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { resolveOmoDefaults } from "../../src/config/omo-defaults"
import { cleanupTempHomes, tempHome } from "./helpers"

afterEach(async () => {
  await cleanupTempHomes()
})

test("plugin discovery stays under the home Bun install when BUN_INSTALL differs", async () => {
  const home = await tempHome()
  const pluginPath = (...segments: string[]): string =>
    join(home.home, ...segments, "install", "global", "node_modules", "omo-ai", "plugin")
  const homePlugin = pluginPath(".bun")
  const alternatePlugin = pluginPath("alternate-bun")
  await mkdir(homePlugin, { recursive: true })
  await mkdir(alternatePlugin, { recursive: true })

  const config = resolveOmoDefaults({ PATH: "", BUN_INSTALL: join(home.home, "alternate-bun") }, home.home)

  expect(config.pluginRoot).toBe(homePlugin)
})
