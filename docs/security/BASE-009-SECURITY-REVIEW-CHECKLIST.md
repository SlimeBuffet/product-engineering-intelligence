# BASE-009: Independent Security Review Checklist

- Review status: **NOT STARTED**
- Target pull request: [PR #54](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/54)
- Review target: inspect the exact latest PR head SHA and record it in the review evidence before starting.
- Review scope: OIDC JWT access-token verification and workspace/project authorization
- Related deployment procedure: [Identity Provider Smoke Test](BASE-009-IDP-SMOKE-TEST.md)

This checklist is for an independent maintainer or security reviewer. It is not a self-certification by the implementation author, a CI report, or a substitute for the live identity-provider deployment smoke test.

## 1. Reviewer and review artifact

Complete before recording a decision:

| Field | Value |
| --- | --- |
| Reviewer GitHub handle | NOT RECORDED |
| Reviewer is not the PR author | NOT VERIFIED |
| Relevant security/authentication experience | NOT RECORDED |
| Review date (UTC) | NOT RECORDED |
| Exact PR head SHA reviewed | NOT RECORDED |
| Review decision | NOT STARTED |
| Follow-up issue(s) | NOT RECORDED |

Review the exact head SHA currently proposed for merge. If the PR head changes after review, determine whether the changes affect any reviewed security boundary; require a focused re-review or a full review as appropriate.

The reviewer must not be the author of PR #54. A comment, self-review, green CI run, or maintainer's implementation notes do not count as independent approval.

## 2. Token profile and claim validation

Inspect `packages/auth/src/oidc-jwt-auth-adapter.ts`, `packages/auth/src/types.ts`, and the corresponding adapter tests.

- [ ] Confirm the accepted token is an OAuth JWT access token using `typ=at+jwt` or `application/at+jwt`; ordinary OIDC ID tokens and generic `typ=JWT` tokens are rejected.
- [ ] Confirm signature verification is performed before any identity is returned.
- [ ] Confirm the algorithm allowlist is explicit, rejects `none` and symmetric algorithms, and retains RS256 for the RFC 9068 profile.
- [ ] Confirm issuer matching is exact and audience validation matches the API resource identifier expected by the deployment.
- [ ] Confirm `exp`, `iat`, `sub`, `client_id`, and `jti` are required and type/value checked; confirm future-issued, expired, stale-but-unexpired, and inconsistent-time tokens fail closed.
- [ ] Confirm the configured clock tolerance and maximum token age cannot be set outside the intended bounds.
- [ ] Confirm malformed, oversized, missing, duplicated, or non-Bearer authorization input cannot bypass verification.
- [ ] Confirm scopes are informational only and do not independently grant workspace membership or privileges.

Reviewer notes / evidence:

> Record relevant source paths, test names, and any RFC/provider interpretation that needs a decision.

NOT RECORDED

## 3. Issuer and JWKS trust boundary

Inspect `packages/auth/src/config.ts`, `packages/auth/src/oidc-jwt-auth-adapter.ts`, the deployment configuration, and the dependency behavior used by the JWKS resolver.

- [ ] Confirm production requires issuer, audience, and JWKS URL together and fails startup when configuration is absent or partial.
- [ ] Confirm production issuer and JWKS endpoints require HTTPS, and development-only HTTP exceptions are restricted to explicit loopback hosts.
- [ ] Confirm URL parsing rejects embedded credentials and fragments; verify the exact issuer comparison is not altered by URL normalization.
- [ ] Confirm the JWKS resolver uses the pinned JOSE `customFetch` hook with `redirect: "error"`, and inspect the regression test proving a redirect destination is never contacted.
- [ ] Confirm the configured JWKS URL is administrator-controlled and direct (no HTTP redirect); review any query parameters against provider requirements.
- [ ] Confirm production egress policy allowlists the intended identity-provider/JWKS destinations and blocks unintended private, link-local, and metadata endpoints. The application-level redirect guard does not itself prevent DNS rebinding or an incorrectly trusted JWKS host.
- [ ] Confirm only administrator-controlled configuration can change the trusted issuer, audience, JWKS URL, algorithm allowlist, or cache policy.
- [ ] Confirm key selection is bound to the verified token algorithm and the provider's published public keys; private key material is never requested or stored by this resource server.
- [ ] Confirm network, timeout, malformed-JWKS, and unknown-key behavior fails closed without silently falling back to a previously trusted identity.

Reviewer notes / evidence:

> Explicitly record the approved JWKS destination/host, the direct-response behavior, outbound egress controls, proxy/DNS assumptions, and any reason private endpoints are intentionally trusted.

NOT RECORDED

## 4. JWKS caching, rollover, and emergency revocation

The current default `AUTH_JWKS_CACHE_MAX_AGE_MS` is 300,000 ms (five minutes); the supported range is 30,000–3,600,000 ms. A removed key may remain trusted until the cached JWKS is refreshed.

- [ ] Review the 30-second cooldown, timeout, cache age, and unknown-`kid` refresh behavior as implemented by the pinned JOSE dependency.
- [ ] Decide whether the configured maximum cache age is acceptable for the chosen provider's normal rotation and emergency-compromise response.
- [ ] Confirm the staging test proves both old and new keys work during overlap and that the old key is rejected after removal and cache refresh/expiry.
- [ ] Confirm outage behavior returns a generic 503 and does not authorize requests using stale assumptions or caller-provided identity.
- [ ] Define the operational response for suspected signing-key compromise, including how to force/accelerate trust refresh or disable the affected issuer while avoiding an undocumented bypass.
- [ ] Confirm the emergency procedure removes the compromised key at the provider and rolls/restarts **every** API replica to discard each process-local JWKS cache; verify old replicas are drained.
- [ ] Decide whether restart-based invalidation meets the required revocation response time. The pinned JOSE resolver exposes `reload()`, but this adapter does not expose an operator control. If a manual refresh control is required, specify privileged authorization, audit logging, and rate limiting; never expose an unauthenticated refresh route.

Reviewer decision on residual key-revocation window:

NOT RECORDED

## 5. Identity mapping and API integration

Inspect `apps/api/src/app.ts`, `apps/api/src/server.ts`, and the workspace route implementation.

- [ ] Confirm the production server creates the adapter from validated environment configuration and injects it into the protected route path.
- [ ] Confirm missing adapter configuration denies protected requests; health checks do not expose protected workspace data.
- [ ] Confirm the actor identity is derived only from the verified issuer/subject pair and that caller-supplied actor IDs, roles, workspace IDs, or permissions are never trusted.
- [ ] Confirm issuer separation is preserved in actor-ID derivation and that provider-specific claims cannot change internal roles.
- [ ] Confirm all unexpected adapter failures fail closed and do not disclose upstream URLs, response bodies, claims, tokens, or internal exceptions.
- [ ] Review the optional resolver injection point. Confirm production `buildApp()` rejects a custom `resolveActor` override for protected workspace routes, even when `authAdapter` is also supplied; test/development injection must not be available as a production bypass.

Reviewer notes / evidence:

NOT RECORDED

## 6. Workspace and project authorization

Inspect the domain service, database queries/migrations, route handlers, and PostgreSQL integration tests. Do not infer authorization correctness from authentication tests alone.

- [ ] Confirm every workspace read/write checks authenticated membership and the required role server-side.
- [ ] Confirm every project and repository-link operation is scoped to both the authorized workspace and the requested resource.
- [ ] Confirm cross-tenant identifiers cannot be used for IDOR-style reads, updates, creates, deletes, or repository-link operations.
- [ ] Confirm authorization is evaluated on every relevant request and is not inherited from client state, token scopes, prompts, or a prior request.
- [ ] Confirm database constraints and transaction boundaries prevent inconsistent workspace/project associations and unauthorized partial writes.
- [ ] Review both allowed and denied cases for owner, admin, member, and non-member identities, including cross-workspace access.

Reviewer notes / evidence:

NOT RECORDED

## 7. Logging, errors, and operational safety

- [ ] Confirm authorization headers, bearer tokens, cookies, raw claims, and provider error payloads are excluded from logs, traces, metrics, and error responses.
- [ ] Confirm 401 invalid-credential responses are distinguishable from 503 identity-provider/JWKS availability failures without leaking sensitive details.
- [ ] Confirm log redaction covers the actual Fastify request/header paths used in production.
- [ ] Confirm no debug/test bypass, static fallback actor, or permissive development configuration can be enabled accidentally in production.
- [ ] Confirm monitoring can detect sustained JWKS failures and auth rejection spikes without recording token contents.

Reviewer notes / evidence:

NOT RECORDED

## 8. Test evidence to inspect

Review the tests at the exact PR head, not only the PR description:

- `packages/auth/test/oidc-jwt-auth-adapter.test.mjs`
- `apps/api/test/workspace-routes.test.mjs` (including production rejection of custom actor resolvers)
- Relevant PostgreSQL integration tests under the database/domain test suites.
- CI quality gates for the exact reviewed commit.

- [ ] Unit tests exercise valid RS256 and ES256 tokens and reject invalid token types, claims, signatures, audiences, issuers, algorithms, and time windows.
- [ ] Tests demonstrate active-adapter JWKS refresh and signing-key overlap.
- [ ] Route tests demonstrate caller-supplied actor headers are ignored and protected routes fail closed.
- [ ] Integration tests demonstrate tenant isolation for reads and writes.
- [ ] Test assertions cover safe 503 behavior and absence of sensitive error details.

CI status and test output:

NOT RECORDED

## 9. Findings and disposition

Record every finding with severity, affected path/line, exploit preconditions, impact, reproducible evidence, and required remediation.

| ID | Severity | Affected path | Finding / evidence | Required action | Status |
| --- | --- | --- | --- | --- | --- |
| — | — | — | No findings recorded yet | — | NOT REVIEWED |

Decision criteria:

- **REQUEST CHANGES / BLOCK** for any exploitable authentication bypass, cross-tenant access, unsafe trust configuration, token-validation defect, sensitive credential leakage, or unresolved Critical/High finding.
- **APPROVE WITH CONDITIONS** only for explicitly documented non-blocking residual risks with an owner, mitigation, and due date accepted by maintainers.
- **APPROVE** only after the reviewer has inspected the exact head, recorded evidence, and confirmed there are no unresolved merge-blocking findings.
- The reviewer must submit the decision through GitHub using their own account. This document alone is not a GitHub approval.

## 10. Separate deployment gate

The independent code review does not complete the live identity-provider smoke test. The separate runbook remains **NOT RUN** until a real selected provider and staging/test deployment have been exercised.

Required before BASE-009 is closed:

- [ ] Independent review recorded on PR #54 by a reviewer other than the PR author.
- [ ] Any blocking review findings resolved and re-reviewed.
- [ ] Identity provider selected and exact issuer/audience/JWKS configuration validated in a protected deployment environment.
- [ ] Positive and negative token tests completed against the real provider.
- [ ] Workspace isolation, key rollover/removal, and JWKS outage/recovery tests completed.
- [ ] Evidence record stored in the deployment ticket/issue without credentials or token material.
- [ ] PR merged only after maintainers explicitly accept the review and deployment evidence.

Current overall status: **NOT COMPLETE**.
