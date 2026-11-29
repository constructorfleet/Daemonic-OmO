import { chmod, mkdir } from "node:fs/promises"
import { homedir } from "node:os"
import { resolve } from "node:path"
import { agentDirForSubject, createUserDirectory } from "../auth/users"
import { createAuthStore } from "../auth/store"
import type { User } from "../core/types"
import { expandTilde } from "../config/paths"
import { SystemClock } from "./system"
import { createRepositories } from "../db/repos"
import { systemRng } from "../config"
import { CliError, openDatabase, readConfig } from "./common"

interface ProvisionOptions {
  readonly issuer: string
  readonly subject: string
  readonly email?: string
  readonly agentDir?: string
}

function parseProvisionOptions(args: readonly string[]): ProvisionOptions {
  const [issuer, subject, ...flags] = args
  if (issuer === undefined || subject === undefined || issuer.trim().length === 0 || subject.trim().length === 0) {
    throw new CliError("usage: omo-daemonic user provision <issuer> <sub> [--email <e>] [--agent-dir <path>]")
  }
  try {
    new URL(issuer)
  } catch (error) {
    if (error instanceof TypeError) throw new CliError("issuer must be a valid URL")
    throw error
  }
  let email: string | undefined
  let agentDir: string | undefined
  for (let index = 0; index < flags.length; index += 2) {
    const flag = flags[index]
    const value = flags[index + 1]
    if (value === undefined) throw new CliError(`${flag ?? "option"} requires a value`)
    if (flag === "--email") email = value
    else if (flag === "--agent-dir") agentDir = value
    else throw new CliError(`unknown provision option: ${flag}`)
  }
  return {
    issuer,
    subject,
    ...(email === undefined ? {} : { email }),
    ...(agentDir === undefined ? {} : { agentDir }),
  }
}

async function provision(args: readonly string[]): Promise<void> {
  const input = parseProvisionOptions(args)
  const loaded = await readConfig()
  const agentDir = input.agentDir === undefined ? undefined : resolve(expandTilde(input.agentDir, homedir()))
  const db = await openDatabase(loaded.home.databaseFile)
  let user: User
  try {
    const repos = createRepositories(db)
    const existing = repos.users.findByOidc(input.issuer, input.subject)
    const directory = agentDir ?? existing?.agentDir ?? agentDirForSubject(loaded.config.users.defaultAgentDirRoot, input.subject)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await chmod(directory, 0o700)
    user = createUserDirectory({
      config: loaded.config,
      secrets: loaded.secrets,
      db,
      repos,
      clock: new SystemClock(),
      rng: systemRng(),
    }, createAuthStore(db)).provision({
      issuer: input.issuer,
      subject: input.subject,
      ...(input.email === undefined ? {} : { email: input.email }),
      agentDir: directory,
    })
  } finally {
    db.close()
  }
  console.log(JSON.stringify({
    id: user.id,
    issuer: user.oidcIssuer,
    sub: user.oidcSub,
    email: user.email,
    agentDir: user.agentDir,
    providerLogin: `Run OMO_CODING_AGENT_DIR="${user.agentDir}" omo auth login on this machine.`,
  }, null, 2))
}

async function listUsers(): Promise<void> {
  const loaded = await readConfig()
  const db = await openDatabase(loaded.home.databaseFile)
  try {
    console.log(JSON.stringify(createRepositories(db).users.list(), null, 2))
  } finally {
    db.close()
  }
}

export async function runUserCommand(args: readonly string[]): Promise<void> {
  if (args[0] === "provision") return provision(args.slice(1))
  if (args[0] === "list" && args.length === 1) return listUsers()
  throw new CliError("usage: omo-daemonic user provision|list")
}
