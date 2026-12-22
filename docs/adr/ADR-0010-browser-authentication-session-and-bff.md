# ADR-0010: Browser Authentication, Session, and BFF Boundary

- Status: Proposed pending production BFF implementation, independent security review, and live identity-provider validation
- Date: 2026-12-22
- Decision owners: Project maintainers
- Scope: Next.js browser authentication, server-side sessions, and the conversation API BFF
- Related task: [CONV-007](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/56)

## Context

The Fastify API is an OAuth JWT access-token resource server. It accepts a Bearer access token, verifies it through the provider-neutral `@pei/auth` adapter, and delegates workspace/project membership to the domain layer. It does not implement browser login, cookies, or an application session.

The Next.js workspace must call that API without exposing access or refresh tokens to browser JavaScript. A browser-facing session also introduces risks that the API resource-server adapter does not solve: session fixation, theft and replay, CSRF, callback replay, refresh-token races, open redirects, and proxy-based SSRF.

CONV-007 requires a provider-neutral design before a concrete OIDC client/session library is selected. BASE-009 / PR #54 remains subject to independent security review and a live smoke test against the selected provider; this ADR does not waive those gates.

## Decision

### 1. Keep the browser session and API resource-server boundaries separate

- The browser communicates only with same-origin Next.js BFF route handlers.
- The BFF is the only component that reads the browser session cookie, retrieves server-held tokens, and calls the Fastify API.
- The BFF forwards the current server-held access token as `Authorization: Bearer` to the fixed API origin.
- The Fastify API continues to validate Bearer access tokens and enforce workspace/project authorization. Do not add cookie authentication to the API or treat a valid web session as a substitute for API authorization.
- The BFF is not an authorization authority. Workspace membership, role, and resource scope remain enforced by the API/domain/database on every request.

### 2. Use OIDC Authorization Code with PKCE

- Use Authorization Code flow with PKCE method `S256`; do not use the implicit flow or send access tokens through the browser redirect.
- Generate cryptographically random, single-use `state` and `nonce` values for every authorization attempt.
- Generate a fresh PKCE verifier per attempt and bind it to the same server-side authorization transaction.
- Store only hashes of state and nonce for lookup/comparison. Keep the PKCE verifier server-side and encrypted at rest if it is persisted.
- Give authorization transactions a short bounded lifetime and consume them atomically once. Replayed, missing, mismatched, or expired state must fail closed.
- Pin the issuer, client ID, redirect URI, and allowed callback origin to server-side configuration. Do not accept issuer, token endpoint, redirect URI, or arbitrary return URL values from browser input.
- Validate the ID token using the selected provider's published signing keys and the OIDC requirements: signature, exact issuer, client audience, expiry, issued-at policy, nonce, and `azp` when required by a multi-audience token. Validate the token response and bind it to the authorization transaction before creating a session.
- Keep provider-specific discovery and endpoint behavior behind the chosen OIDC client adapter. The implementation spike must verify the library's actual handling of discovery, issuer binding, PKCE, nonce, callback errors, and key rotation before adoption.

### 3. Use opaque, rotated, server-side sessions

- Generate a cryptographically random session identifier with at least 256 bits of entropy.
- Set a host-only cookie named `__Host-pei_session` in production with `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, and no `Domain` attribute. Do not expose the identifier to React state, page props, URLs, localStorage, or sessionStorage.
- Store only a SHA-256 digest of the session identifier as the database lookup key; never store or log the raw cookie value.
- Rotate the session identifier after successful login and after security-sensitive lifecycle changes, including refresh-token rotation or privilege changes. Invalidate the previous identifier atomically so it cannot be replayed.
- Enforce both idle and absolute expiration. Both lifetimes must have explicit, bounded configuration defaults; indefinite sessions are prohibited. The actual defaults must be recorded and reviewed in the implementation PR.
- Persist sessions in a shared server-side store so multiple web instances can validate the same session and logout/revocation takes effect across instances.
- Revoke the server-side session immediately on logout and clear the cookie with matching attributes. Provider token revocation or OIDC end-session behavior may be used when supported, but local session invalidation is authoritative.

### 4. Protect tokens and authorization transactions at rest

- Access and refresh tokens must remain server-side and must be encrypted before persistence using authenticated encryption (AES-256-GCM or an equivalently reviewed scheme).
- Obtain encryption keys from the deployment secret-management system, never from source control or the same database being encrypted. Keep encryption keys separate from database credentials and OIDC client secrets.
- Persist a key version with each encrypted value so key rotation can be performed without silently losing the ability to decrypt active sessions. Define a controlled re-encryption and retirement procedure before production.
- Do not store the ID token after validating the login response unless a specific, documented feature requires it; keep only the normalized identity attributes needed for the application session.
- Apply the same encryption and short lifetime to any persisted PKCE verifier or other transient credential-bearing authorization data.
- Do not write raw tokens, authorization codes, PKCE verifiers, cookie values, encryption keys, or unredacted provider responses to logs, telemetry, traces, errors, or browser-visible payloads.

### 5. Protect BFF mutations against CSRF and origin confusion

- Use `SameSite=Lax` as a defense-in-depth cookie setting; it is not the only CSRF control.
- Require a synchronizer CSRF token for state-changing BFF requests and validate the request `Origin` against the configured public application origin.
- Validate the effective host and scheme against trusted deployment configuration. Trust forwarded host/protocol headers only when they are set by a known reverse proxy.
- Reject missing, malformed, or unexpected Origin values for browser mutations. Define an explicit policy for non-browser service calls rather than weakening the browser route.
- Use GET only for read-only operations. Do not mutate server state through GET handlers.

### 6. Keep the API proxy strictly allowlisted

- Keep `API_BASE_URL` server-only and fixed by deployment configuration. Never accept an upstream origin, URL, path prefix, or redirect destination from the browser.
- Map a finite set of supported BFF operations to the six known CONV-003 conversation routes and their permitted HTTP methods.
- Construct upstream paths from validated workspace/project/conversation identifiers; encode path segments and reject unexpected query/body fields.
- Do not forward browser Authorization, Cookie, Host, or arbitrary forwarding headers to the API. Attach only the server-held Bearer token and a bounded set of explicitly approved correlation/content headers.
- Reject upstream redirects rather than following them to an unapproved host.
- Preserve the established versioned API error envelope while removing internal upstream details and secrets.

### 7. Handle refresh and logout as security-sensitive transactions

- Refresh access tokens only on the server. Serialize concurrent refresh attempts for a session so one refresh token cannot be consumed in parallel by multiple requests.
- When the provider uses refresh-token rotation, persist the new token and rotate the local session atomically before returning success. Treat suspected refresh-token reuse or invalidation as a reason to revoke the session and require reauthentication.
- Bound refresh retries and never fall back to an expired access token after a refresh failure.
- A logout request revokes the local session before returning success. Provider revocation is attempted only against a configured, trusted endpoint and must not make the old local session usable again if the provider is unavailable.

## Alternatives considered

### Browser storage of access or refresh tokens

Rejected. JavaScript-readable storage makes bearer credentials available to injected scripts and creates unnecessary token-exfiltration risk.

### Cookie authentication added directly to the Fastify API

Rejected for this phase. It would mix browser session semantics with the existing Bearer resource-server contract and duplicate cookie/CSRF concerns across API clients. The same-origin BFF keeps browser credentials at the web boundary.

### Long-lived opaque session with no server-side revocation

Rejected. A stolen cookie would remain useful until expiry, and logout would not invalidate existing sessions consistently across multiple web instances.

### Plaintext tokens in the session database

Rejected. A database read or backup disclosure would expose reusable provider credentials. Authenticated encryption and a separately managed key are required.

### In-memory-only sessions

Rejected for deployment. It does not provide consistent sessions across multiple web instances and loses all sessions on process restart. An in-memory store may be used only in isolated unit tests.

### Provider-specific login implementation inside the UI

Rejected. Provider details and confidential client credentials must not enter browser code or React state. The identity provider remains replaceable behind a server-side OIDC adapter.

### Selecting an OIDC library in this ADR

Deferred. A bounded implementation spike must compare maintained options against the requirements above, the pinned Node.js runtime, library security history, PKCE/state/nonce behavior, token validation, refresh rotation, revocation support, API ergonomics, license, and upgrade policy. Do not select a library based on API familiarity alone.

## Consequences

Positive:

- Browser JavaScript never receives reusable access or refresh tokens.
- The API's existing Bearer resource-server contract and server-side authorization model remain unchanged.
- Session invalidation is shared across web instances and can be made immediate.
- CSRF, callback replay, open-proxy, token-at-rest, and refresh-race risks have explicit controls to implement and test.
- The OIDC provider and client library can be selected independently of the conversation API contract.

Trade-offs and risks:

- The BFF and shared session store add server-side state and operational dependencies.
- Token encryption introduces a key-management and rotation responsibility.
- Refresh-token rotation and cross-instance locking require careful transactional behavior.
- Cookie sessions do not eliminate XSS; UI output encoding, CSP, and dependency hygiene remain necessary.
- A provider may have non-standard discovery, token, revocation, or logout behavior that must be validated without weakening the stated controls.

## Evidence and validation

This ADR records a proposed security boundary; it does not claim the browser session has been implemented or deployed.

Before implementation is promoted beyond a draft:

- Treat the existing CONV-009/CONV-010/CONV-011 mock prototypes as feasibility evidence only. Before production, select a provider-neutral OIDC client and pin its version in the implementation PR after reviewing the exact required behavior and upgrade policy.
- Add unit and integration tests for state/nonce mismatch, callback replay, PKCE binding, ID-token validation, session fixation prevention, session rotation, idle/absolute expiry, encrypted token storage, key rotation, concurrent refresh, logout/revocation, CSRF, origin validation, and proxy allowlisting.
- Add browser tests proving that session identifiers and bearer tokens are absent from localStorage, sessionStorage, rendered markup, URLs, logs, and error payloads.
- Complete independent security review of the browser session/BFF boundary.
- Execute the provider-specific staging smoke test after the deployment owner selects an IdP and supplies the actual issuer, client, redirect, audience, JWKS, and revocation configuration.
- Preserve the BASE-009 independent review and live API resource-server smoke-test gates. This ADR does not replace them.

## Feasibility evidence

The repository now has isolated mock-provider feasibility work, but none of it is a production selection or live identity-provider validation:

- [CONV-009 / PR #60](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/60) exercises Authorization Code + PKCE against a mock OIDC provider.
- [CONV-010 / PR #62](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/62) compares Better Auth OIDC/session behavior against the same security requirements.
- [CONV-011 / PR #64](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/64) and [PR #65](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/65) test digest-only sessions, encrypted token envelopes, refresh serialization, and fail-closed recovery using PostgreSQL and mock providers.

The current leading feasibility path is an application-owned `openid-client` integration, but its session/key material and secret resolver remain test-only. Production still requires a real KMS/Vault integration, BFF implementation, selected IdP, live provider tests, multi-instance operation checks, and independent security review. ADR-0010 therefore remains Proposed.

## References

- Related issue: [CONV-007 / #56](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/56)
- Related issue: [BASE-009 / #25](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/25)
- Related PR: [BASE-009 / #40](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/54)
- Related ADR: [ADR-0008 — Authentication and authorization baseline](ADR-0008-authentication-and-authorization.md)
- Related implementation: [CONV-003 / PR #54](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/54)
