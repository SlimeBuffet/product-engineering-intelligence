# CONV-011 — Digest-only session storage prototype

This isolated test spike evaluates whether Better Auth can keep the raw opaque session token out of PostgreSQL while preserving its existing runtime cookie and lookup behavior.

## Prototype boundary

- Better Auth is pinned to `1.7.31`; PostgreSQL is used for the session record store.
- The Better Auth memory adapter holds non-session models only. A wrapper intercepts the session model and writes the session into a dedicated PostgreSQL table.
- PostgreSQL stores a SHA-256 digest in `token_digest`; the JSON payload deliberately excludes the raw token.
- The raw token is returned only to the in-memory Better Auth session path when the request already supplied it, allowing the existing host-only cookie flow to continue.
- The PostgreSQL tests cover session creation and digest-only persistence, lookup by presented token (including `IN`), a non-token update, sign-out revocation, token rotation (old digest removed/new digest active), and user-wide revocation of multiple sessions.

## What this does not prove

This is a feasibility harness, not a production adapter. User, account, verification and other non-session records are held by the in-memory adapter. The PostgreSQL table is an isolated prototype table, not a migration for the production Better Auth schema.

The wrapper intentionally supports only a bounded set of session predicates and rejects OR predicates or unscoped destructive writes. It does not yet prove complete compatibility with every Better Auth plugin, session listing, secondary storage, multi-instance refresh concurrency, transaction rollback across all models, schema upgrades, or production observability. Those are follow-up requirements before any production use.

No application workspace dependency, root lockfile change, production login, provider selection, or ADR-0009 status change is part of this spike.
