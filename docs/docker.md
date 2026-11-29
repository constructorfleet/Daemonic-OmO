# Docker

The image builds the web assets and runs the daemon with Bun 1.4.4. It also installs the contract-tested `omo-ai` version 5.1.79 inside the image. No host package manifest or lockfile is changed.

Build from the repository root:

```sh
docker build --build-arg OMO_AI_VERSION=5.1.79 -t omo-daemonic:local .
```

For a loopback-only development container, start the daemon on its secure `127.0.0.1` listener and use the local TCP proxy:

```sh
docker compose up --build
```

Then open `http://127.0.0.1:8788/`. Compose publishes the proxy only on host loopback; the daemon itself remains bound to `127.0.0.1:8787` inside the shared container network. The example deliberately has no OIDC login; use the loopback break-glass token for API checks. Stop the stack with `docker compose down`; the named data volume is retained.

The image persists daemon state in `/var/lib/omo-daemonic`, including its database, secrets, runs and worktrees. The example places agent directories under that volume. For a real account, set `users.defaultAgentDirRoot` and each user's `agentDir` to mounted directories containing that account's omo state, then authenticate the provider from inside the container using omo's supported CLI.

## OIDC deployment with Keycloak

`compose.oidc.yaml` runs a complete network deployment: Keycloak as the identity provider, Caddy terminating TLS, and the daemon on a private network that only Caddy can reach. Export a provider key and start it:

```sh
export ZAI_API_KEY=...
docker compose -f compose.oidc.yaml up -d --build
```

Open `https://omo.localhost:8443/` and sign in through Keycloak. Caddy signs both `omo.localhost` and `auth.localhost` with its own local CA, so the browser shows a certificate warning until you trust `/data/caddy/pki/authorities/local/root.crt` from the `caddy-data` volume. The `omo` realm in `docker/oidc/realm-omo.json` has two users:

| User | Password | Role |
| --- | --- | --- |
| `alice` | `alice-dev-password` | admin, through the `omo-admins` group |
| `bob` | `bob-dev-password` | user |

Every user who signs in gets an own agent directory under `/var/lib/omo-daemonic/agents`. The realm users, passwords and the client secret in `docker/oidc/client-secret` are development values; replace them before exposing the stack. Keycloak's admin console is at `https://auth.localhost:8443/admin/` (user `admin`, password `$KEYCLOAK_ADMIN_PASSWORD` or `admin-dev-password`).

The daemon starts omo with an allowlisted environment, so a provider key in the container environment reaches omo only through `omo.passEnv` in `config.jsonc`. `docker/oidc/config.jsonc` forwards `ZAI_API_KEY`; list the variables your providers read. Forwarded variables reach every user's omo processes. Users who should spend their own provider accounts need an `auth.json` in their agent directory instead.

The gated browser test signs in as both users against the running stack and spends one provider turn:

```sh
OMO_OIDC_STACK=1 OMO_CONTRACT=1 OMO_CONTRACT_SPEND=1 ./scripts/bun run --cwd packages/web e2e -- --config playwright.live.config.ts --grep Keycloak
```

Stop it with `docker compose -f compose.oidc.yaml down`.

## Other reverse proxies

For network access beyond loopback, mount a real `config.jsonc` and run behind a TLS-terminating reverse proxy. Set `listen.host` to `0.0.0.0`, `publicUrl` to the external HTTPS URL, configure OIDC, `trustedHosts`, and the proxy peer addresses in `trustedProxies`. Keep the daemon port on a private container network and publish only the proxy. The daemon refuses a non-loopback listener without OIDC and an HTTPS `publicUrl`.

The container runs `serve` in the foreground. Use Docker's restart policy for service restarts; the image does not install or modify a host LaunchAgent.
