# ADR 0003: Scheduler and loop semantics

- Status: Accepted
- Date: 2026-11-28

Each schedule occurrence has a stable fire key and is decided in the same
transaction as its run record and event; explicit overlap and misfire policies
handle queued or missed slots. A schedule fire gets its own daemon worktree,
while all iterations of one loop share a worktree.

Every loop iteration is a persisted Run. The engine owns dispatch, cancellation,
timeouts, recovery and thread access; a continue-mode follow-up waits until its
predecessor is closed, and loop evaluation never calls the gateway directly.
Done checks run only when authorized, and marker completion is accepted only
from a whole-line marker in the final assistant turn with the loop nonce.
