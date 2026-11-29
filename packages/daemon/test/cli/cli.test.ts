import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Database } from "bun:sqlite"
import { runDoctor, renderLaunchAgentPlist } from "../../src/cli/main"
import { agentDirProbe, launchdProbe } from "../../src/doctor"
import { SystemFs } from "../../src/cli/system"
import { waitForReady } from "../../src/cli/readiness"
import { FakeClock } from "../support/fakes"

const roots: string[] = []

afterEach(async () => {
  const cleanup = roots.splice(0)
  await Promise.all(cleanup.map((root) => rm(root, { recursive: true, force: true })))
})

async function tempHome(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "omo-daemonic-cli-"))
  roots.push(root)
  const home = join(root, "home")
  const agentRoot = join(root, "agents")
  await mkdir(home)
  await writeFile(join(home, "config.jsonc"), JSON.stringify({
    users: {
      defaultAgentDirRoot: agentRoot,
      bootstrapAdmin: { agentDir: join(root, "bootstrap-agent") },
    },
    omo: { bin: join(root, "omo"), pluginRoot: join(root, "plugin") },
  }))
  return home
}

async function cli(home: string, ...args: string[]): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, "../../src/cli/main.ts"), ...args], {
    env: { ...process.env, OMO_DAEMONIC_HOME: home },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { code, stdout, stderr }
}

describe("daemon CLI", () => {
  test("launch agent plist uses the private runtime and this checkout", async () => {
    const actual = renderLaunchAgentPlist({
      bunPath: "/Users/tester/.omo-daemonic/runtime/bun-1.4.4/bun",
      entryPath: "/work/omo-daemonic/packages/daemon/src/cli/main.ts",
      daemonHome: "/Users/tester/.omo-daemonic",
      userHome: "/Users/tester",
    })
    const expected = await readFile(join(import.meta.dir, "launch-agent.plist"), "utf8")

    expect(actual).toBe(expected)
    expect(actual).not.toContain("BUN_INSTALL")
  })

  test("doctor reports every probe and fails when any probe fails", async () => {
    const report = await runDoctor([
      { name: "bun.version", run: async () => ({ ok: true, detail: "1.4.4" }) },
      { name: "sdk.load", run: async () => ({ ok: false, detail: "plugin root not found" }) },
      { name: "launchd.loaded", run: async () => ({ ok: true, detail: "loaded" }) },
    ])

    expect(report.ok).toBe(false)
    expect(report.probes).toEqual([
      { name: "bun.version", ok: true, detail: "1.4.4" },
      { name: "sdk.load", ok: false, detail: "plugin root not found" },
      { name: "launchd.loaded", ok: true, detail: "loaded" },
    ])
  })

  test("the launchd probe passes as not applicable off macOS, where the container runtime supervises serve", async () => {
    const report = await runDoctor([launchdProbe("linux", 1_000)])

    expect(report).toEqual({
      ok: true,
      probes: [{ name: "launchd.loaded", ok: true, detail: "not applicable on linux; the service manager supervises serve" }],
    })
  })

  test("an agent dir without auth.json passes only when omo.passEnv forwards a set variable", async () => {
    const root = await mkdtemp(join(tmpdir(), "omo-daemonic-agentdir-"))
    roots.push(root)
    const cli = { authCheck: async () => ({ ok: true, detail: "unused" }) }

    const forwarded = await runDoctor([agentDirProbe("agentDir.alice", root, { fs: new SystemFs(), cli, forwardedEnv: ["ZAI_API_KEY"] })])
    const none = await runDoctor([agentDirProbe("agentDir.alice", root, { fs: new SystemFs(), cli, forwardedEnv: [] })])

    expect(forwarded.probes).toEqual([{ name: "agentDir.alice", ok: true, detail: `${root}: auth.json has no provider credentials; omo.passEnv forwards ZAI_API_KEY` }])
    expect(none.probes).toEqual([{ name: "agentDir.alice", ok: false, detail: `${root}: auth.json has no provider credentials` }])
  })

  test("startup readiness uses its configured poll interval and timeout", async () => {
    const clock = new FakeClock({ wallMs: 0 })
    let attempts = 0
    let ready = false
    const waiting = waitForReady({
      check: async () => {
        attempts += 1
        return ready
      },
      clock,
      timeoutMs: 1_000,
      pollIntervalMs: 50,
    })

    await Promise.resolve()
    expect(attempts).toBe(1)
    expect(clock.pendingTimerCount).toBe(1)
    clock.advance(50)
    await Promise.resolve()
    await Promise.resolve()
    expect(attempts).toBe(2)
    expect(clock.pendingTimerCount).toBe(1)
    ready = true
    clock.advance(50)
    await waiting

    expect(attempts).toBe(3)
  })

  test("user provision creates a private agent dir and upserts the identity", async () => {
    const home = await tempHome()
    const first = await cli(home, "user", "provision", "https://issuer.test", "qa-user", "--email", "first@example.test")
    expect(first.code).toBe(0)

    const second = await cli(home, "user", "provision", "https://issuer.test", "qa-user", "--email", "qa@example.test")
    expect(second.code).toBe(0)
    expect(second.stdout).toContain("qa@example.test")
    expect(second.stdout).toContain("providerLogin")
    expect(second.stdout).not.toContain('"host"')

    const db = new Database(join(home, "daemon.sqlite"), { readonly: true })
    try {
      const rows = db.query<{ readonly oidc_issuer: string; readonly oidc_sub: string; readonly email: string; readonly agent_dir: string }, []>(
        "SELECT oidc_issuer, oidc_sub, email, agent_dir FROM users WHERE oidc_issuer = 'https://issuer.test' AND oidc_sub = 'qa-user'",
      ).all()
      expect(rows).toHaveLength(1)
      expect(rows.map(({ oidc_issuer, oidc_sub, email }) => ({ oidc_issuer, oidc_sub, email }))).toEqual([
        { oidc_issuer: "https://issuer.test", oidc_sub: "qa-user", email: "qa@example.test" },
      ])
      const agentDir = rows.at(0)?.agent_dir
      expect(agentDir?.startsWith(join(roots[0] ?? "", "agents"))).toBe(true)
      expect(agentDir === undefined ? 0 : (await stat(agentDir)).mode & 0o777).toBe(0o700)
    } finally {
      db.close()
    }
  })

  test("user list shows provisioned identities", async () => {
    const home = await tempHome()
    const provisioned = await cli(home, "user", "provision", "https://issuer.test", "qa-user")
    expect(provisioned.code).toBe(0)

    const listed = await cli(home, "user", "list")

    expect(listed.code).toBe(0)
    expect(listed.stdout).toContain("https://issuer.test")
    expect(listed.stdout).toContain("qa-user")
  })
})
