# Project instructions

## Workspace

This repository is a Bun 1.4.4 workspace with four packages:

- `packages/store` owns the shared, read-only omo state reader.
- `packages/tui` owns the `omo-agents` terminal viewer.
- `packages/daemon` owns the daemon, HTTP API, persistence and CLI.
- `packages/web` owns the React web app.

`packages/tui` is the canonical source for `omo-agents`; the former standalone
viewer checkout is frozen.

## Boundaries

- Use `scripts/bun` from the repository root for every Bun command. Do not
  substitute the Bun on `PATH`.
- The store, daemon and viewer may read omo-owned state, but must never write
  omo session, task, schedule, gateway or DAG stores. Mutations go through omo's
  supported SDK or CLI.
- Do not modify the upstream omo checkout, the frozen viewer checkout, or omo's
  own LaunchAgent files.
- Do not run interactive omo commands, `omo remote bootstrap`, or `sudo` in
  daemon, CLI or QA work.
- Keep resource limits configurable; any upstream-fixed ceiling must be
  documented and generous where the contract permits.
- `packages/web/src/routeTree.gen.ts` is generated and ignored. Do not add it to
  source control.

## Verification

Run from the repository root:

```sh
./scripts/bun run typecheck
./scripts/bun run test
./scripts/bun test packages/web
./scripts/bun run --cwd packages/web build
./scripts/bun run --cwd packages/web e2e
./scripts/bun run test:contract
```

Live omo tests require their documented `OMO_CONTRACT` gates. The spend-gated
turn test also requires `OMO_CONTRACT_SPEND=1`.
