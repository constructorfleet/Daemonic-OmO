import { describe, expect, test } from "bun:test"

import { CONTRACT, parseThreadList } from "../contract/harness"
import { startLiveEnvironment, health, listedThreads } from "./support"

describe.skipIf(!CONTRACT.spend)("live daemon restart", () => {
  test("restarts with a new incarnation and reconciles an existing omo thread", async () => {
    const live = await startLiveEnvironment()
    try {
      const name = `odm-qa-restart-${Date.now()}`
      const thread = await live.createThread(name)
      const first = await live.startDaemon()
      const before = await health(live)
      expect((await listedThreads(live)).some((row) => row["thread"] === thread)).toBe(true)
      await first.stop()

      await live.startDaemon()
      const after = await health(live)
      expect(after["incarnation"]).not.toBe(before["incarnation"])
      expect((await listedThreads(live)).some((row) => row["thread"] === thread)).toBe(true)

      const cliThreads = parseThreadList((await live.runOmo(["thread", "list", "--json", "--all-scope"])).json)
      expect(cliThreads.some((row) => row.thread === thread)).toBe(true)
    } finally {
      await live.stop()
    }
  }, 300_000)
})
