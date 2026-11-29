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

For network access beyond loopback, mount a real `config.jsonc` and run behind a TLS-terminating reverse proxy. Set `listen.host` to `0.0.0.0`, `publicUrl` to the external HTTPS URL, configure OIDC, `trustedHosts`, and the proxy peer addresses in `trustedProxies`. Keep the daemon port on a private container network and publish only the proxy. The daemon refuses a non-loopback listener without OIDC and an HTTPS `publicUrl`.

The container runs `serve` in the foreground. Use Docker's restart policy for service restarts; the image does not install or modify a host LaunchAgent.
