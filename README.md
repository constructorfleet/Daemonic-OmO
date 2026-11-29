# omo-daemonic

omo-daemonic is a local daemon and web app for managing projects, agent sessions, schedules, loops and DAG runs through omo. The daemon uses omo's thread interface for agent actions and reads omo-owned stores without writing to them.

## Requirements

- macOS with launchd for the background service.
- omo-ai installed and configured on this machine.
- Bun 1.4.4. Repository commands use the private runtime through `scripts/bun`; do not substitute the Bun on `PATH`.
- An OIDC provider for browser access beyond loopback.

## Build and verify

From the repository root:

<!-- verify -->
```sh
./scripts/bun --version
./scripts/bun run --cwd packages/web build
./scripts/bun run typecheck
```

Run the route-table generator after changing daemon routes:

<!-- verify -->
```sh
./scripts/bun run scripts/daemon-routes.ts
```

The build and test commands are:

```sh
./scripts/bun run test
./scripts/bun test packages/web
./scripts/bun run --cwd packages/web e2e
./scripts/bun run test:contract
```

The contract suite uses a temporary omo agent directory. To include its single real
provider turn, set `OMO_CONTRACT_SPEND=1` explicitly.

## Install

Install workspace dependencies, build the web app, then install the launchd user agent:

```sh
./scripts/bun install
./scripts/bun run --cwd packages/web build
omo-daemonic install
```

The service reads `config.jsonc` from `$OMO_DAEMONIC_HOME` or
`~/.omo-daemonic/config.jsonc`. Create the config before installing the service.
Useful service commands are `omo-daemonic start`, `status`, `open`, `stop`,
`uninstall` and `doctor --json`. `omo-daemonic install` registers
`dev.omo-daemonic.daemon` with the current user's launchd domain.

To use a non-default home for a one-off command, set `OMO_DAEMONIC_HOME`:

```sh
OMO_DAEMONIC_HOME="$HOME/.omo-daemonic" omo-daemonic doctor --json
```

## Docker

See [Docker deployment](docs/docker.md) for the Bun 1.4.4 image, loopback run, persistent data volume, and OIDC/reverse-proxy configuration.

## OIDC and reverse proxy

Register an OIDC confidential client with the redirect URI
`https://agents.example.com/auth/callback`. Save its client secret in a file
readable only by the daemon user, then reference that file in `config.jsonc`:

```json
{
  "listen": { "host": "127.0.0.1", "port": 8787 },
  "publicUrl": "https://agents.example.com",
  "trustedHosts": ["agents.example.com"],
  "trustedProxies": ["127.0.0.1"],
  "oidc": {
    "issuer": "https://login.example.com",
    "clientId": "omo-daemonic",
    "clientSecretFile": "secrets/oidc-client-secret",
    "scopes": ["openid", "profile", "email"],
    "redirectPath": "/auth/callback",
    "adminSubjects": [
      { "issuer": "https://login.example.com", "sub": "replace-with-admin-subject" }
    ],
    "groupsClaim": "groups",
    "adminGroup": "omo-daemonic-admin"
  },
  "users": {
    "allowSelfSignup": false,
    "defaultAgentDirRoot": "~/.omo-daemonic/agents",
    "bootstrapAdmin": {
      "oidcSub": "replace-with-admin-subject",
      "agentDir": "~/.omo/agent"
    }
  }
}
```

`clientSecretFile` is resolved relative to the daemon home when it is not absolute.
Keep it outside the web root and set file permissions to `0600`. `adminSubjects`
matches an exact issuer and subject. Group-based admin access is optional and
requires both `groupsClaim` and `adminGroup`.

For a reverse proxy, keep the daemon on loopback, terminate TLS at the proxy, and
set `publicUrl` to the external HTTPS URL. `trustedHosts` lists accepted host
values. `trustedProxies` lists the proxy's exact socket peer addresses; forwarded
host and client-address headers are trusted only from those peers. Do not expose
a non-loopback listener without OIDC and an HTTPS `publicUrl`.

## Provision users

Only provisioned OIDC identities can sign in unless `allowSelfSignup` is enabled.
An administrator provisions a user and an agent directory with:

```sh
omo-daemonic user provision \
  "https://login.example.com" \
  "replace-with-subject" \
  --email "user@example.com" \
  --agent-dir "~/.omo-daemonic/agents/user-1"
```

Each user keeps their own omo identity and provider credentials. Sign in to the
provider from a terminal with that user's directory, for example:

```sh
OMO_CODING_AGENT_DIR="$HOME/.omo-daemonic/agents/user-1" omo auth login
```

Provider login stays on the machine; the web app does not collect AI-provider
credentials. `omo-daemonic user list` shows provisioned identities. Administrators
can also provision users and manage their roles, agent directories, and allowed roots from the Admin page.

## Security model

OIDC sessions, project ownership, host checks, CSRF tokens and origin checks
protect browser requests. The daemon gives each provisioned user an agent
directory and scopes API data to that user; administrators can inspect all users.
This is application-level isolation, not an operating-system sandbox: the daemon
and every agent run as the same macOS user. Do not use it as a boundary between
mutually untrusted people.

The daemon never edits omo's session, task, schedule or DAG stores. It reads those
files and performs mutations through omo's SDK or CLI. A loop `check` command runs
outside omo's permission model, so it is available only to administrators or to
projects with full-access opt-in. Spawn, message, interrupt, close and kill-switch
actions are recorded in the daemon audit log.

The kill switch pauses the user's schedules, cancels their active loops and runs,
and holds new spawns until an administrator releases it. Children that remain
after a thread closes are reported as orphaned; the daemon does not delete their
worktrees.

## Limits and compatibility

The `defaults`, `hardCaps` and `limits` sections in `config.jsonc` control run and
loop concurrency, time budgets, schedule catch-up, retention, observer reads,
queues, buffers, DAG snapshot sizes and command timeouts. The
`limits.dagRunMaxBytes` value sets the per-record DAG snapshot ceiling (512 KiB
by default). Users can lower their defaults in Settings; each schedule and loop
can set its own supported values. `hardCaps` are the administrator's maximums.
The only upstream-fixed ceiling is the 1 MiB thread message size; configuration
can lower it, not raise it.

`omo-daemonic doctor --json` reports checks for the daemon, OIDC discovery, omo,
the thread SDK, provider credentials and launchd. The `/api/v1/health` response
includes the compatibility report. A degraded SDK disables gateway actions
instead of falling back to another agent engine. Run
`./scripts/bun run test:contract` to check the installed omo contract.

## Live verification

The live daemon restart test and browser suite use a temporary daemon home, a
local mock OIDC provider and a real omo thread host. The browser scenarios can
make real provider requests. Run them only with explicit provider-spend
authorization:

```sh
OMO_CONTRACT=1 OMO_CONTRACT_SPEND=1 ./scripts/bun test ./packages/daemon/test/live/restart.live.test.ts
OMO_CONTRACT=1 OMO_CONTRACT_SPEND=1 ./scripts/bun run --cwd packages/web e2e -- --config playwright.live.config.ts
```

The web command uses a dedicated Playwright config because live tests must not
start the local preview server.

## Registered API routes

This table is generated from the route registry. Run
`./scripts/bun run scripts/daemon-routes.ts` and compare its output with the block
below; the documentation test checks that they match.

<!-- GENERATED API ROUTES: BEGIN -->
| Method | Path |
| --- | --- |
| `GET` | `/api/v1/admin/compat` |
| `GET` | `/api/v1/admin/users` |
| `POST` | `/api/v1/admin/users` |
| `PATCH` | `/api/v1/admin/users/:id` |
| `GET` | `/api/v1/audit` |
| `GET` | `/api/v1/dag-library` |
| `GET` | `/api/v1/docs/:docId` |
| `GET` | `/api/v1/docs/:docId/images/:sha256` |
| `GET` | `/api/v1/docs/:docId/turns/:turnId` |
| `GET` | `/api/v1/events` |
| `GET` | `/api/v1/health` |
| `GET` | `/api/v1/kill-switch` |
| `POST` | `/api/v1/kill-switch` |
| `POST` | `/api/v1/kill-switch/release` |
| `GET` | `/api/v1/loops` |
| `GET` | `/api/v1/loops/:id` |
| `POST` | `/api/v1/loops/:id/cancel` |
| `GET` | `/api/v1/me` |
| `GET` | `/api/v1/me/settings` |
| `PATCH` | `/api/v1/me/settings` |
| `GET` | `/api/v1/omo/schedules` |
| `POST` | `/api/v1/omo/schedules/:id/cancel` |
| `GET` | `/api/v1/projects` |
| `POST` | `/api/v1/projects` |
| `DELETE` | `/api/v1/projects/:id` |
| `GET` | `/api/v1/projects/:id` |
| `PATCH` | `/api/v1/projects/:id` |
| `POST` | `/api/v1/projects/:id/archive` |
| `GET` | `/api/v1/projects/:id/dag-runs` |
| `GET` | `/api/v1/projects/:id/dag-runs/:runId/events` |
| `POST` | `/api/v1/projects/:id/loops` |
| `POST` | `/api/v1/projects/:id/runs` |
| `GET` | `/api/v1/projects/:id/schedules` |
| `POST` | `/api/v1/projects/:id/schedules` |
| `POST` | `/api/v1/projects/:id/schedules/preview` |
| `GET` | `/api/v1/runs` |
| `GET` | `/api/v1/runs/:id` |
| `POST` | `/api/v1/runs/:id/cancel` |
| `POST` | `/api/v1/runs/:id/retry` |
| `DELETE` | `/api/v1/schedules/:id` |
| `GET` | `/api/v1/schedules/:id` |
| `PATCH` | `/api/v1/schedules/:id` |
| `POST` | `/api/v1/schedules/:id/fire` |
| `POST` | `/api/v1/schedules/:id/pause` |
| `GET` | `/api/v1/schedules/:id/preview` |
| `POST` | `/api/v1/schedules/:id/resume` |
| `GET` | `/api/v1/stream` |
| `POST` | `/api/v1/stream/:streamId/docs` |
| `DELETE` | `/api/v1/stream/:streamId/docs/:docId` |
| `GET` | `/api/v1/threads` |
| `POST` | `/api/v1/threads/:thread/close` |
| `POST` | `/api/v1/threads/:thread/interrupt` |
| `POST` | `/api/v1/threads/:thread/model` |
| `POST` | `/api/v1/threads/:thread/send` |
| `GET` | `/auth/callback` |
| `GET` | `/auth/login` |
| `POST` | `/auth/logout` |
<!-- GENERATED API ROUTES: END -->

## Decisions

- [Thread SDK and gateway](docs/adr/0002-thread-sdk-and-gateway.md)
- [Scheduler and loop semantics](docs/adr/0003-scheduler-and-loop-semantics.md)
- [OIDC and per-user agent directories](docs/adr/0004-oidc-and-agent-directories.md)
- [Monorepo and shared store](docs/adr/0005-monorepo-and-shared-store.md)
- [TUI transcript reading](packages/tui/docs/adr/0001-transcript-reading-and-anchoring.md)
