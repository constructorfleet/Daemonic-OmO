# ADR 0005: Monorepo and shared store

- Status: Accepted
- Date: 2026-11-28

The omo-agent-viewer history is kept in `packages/tui`, with its `omo-agents`
package name and executable preserved. `packages/store` is the single
read-only implementation for task records, root sessions and transcripts used
by both the TUI and daemon.

The old standalone viewer checkout remains frozen. Sharing the reader prevents
the browser and terminal views from drifting while keeping omo's on-disk stores
outside the daemon's write boundary.
