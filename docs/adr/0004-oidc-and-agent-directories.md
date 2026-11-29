# ADR 0004: OIDC identities and agent directories

- Status: Accepted
- Date: 2026-11-28

OIDC issuer and subject identify a provisioned user; each user maps to a
separate omo agent directory, and project, run, audit and stream access is
scoped to that user unless the account has the administrator role. Remote
listeners require OIDC and an HTTPS public URL, and forwarded host and client
address headers are accepted only from configured proxy peers.

This is application-level tenant isolation, not an operating-system boundary:
the daemon and all agents run as the same macOS user, with no OS sandbox.
Provider credentials stay in the user's local agent directory and are not
collected by the web app.
