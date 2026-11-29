# ADR 0002: Thread SDK boundary and recovery

- Status: Accepted
- Date: 2026-11-25

The daemon runs agent work through omo's thread SDK in a per-agent-directory
bridge process and never writes omo-owned stores or falls back to `omo -p`.
The contract spike showed that script-created sessions cannot request wider
permission presets and that a reopened unattended session will not run from an
SDK `send`; therefore runs use the agent-directory default, the operator is
pinned, and recovery releases an unattended hold through
`omo host session prompt` after checking the transcript baseline.

The upstream requests are a documented creator permission-mode option bounded
by the agent directory and an SDK resume operation for unattended holds. Until
those exist, the bridge reports SDK failures as degraded rather than switching
engines.
