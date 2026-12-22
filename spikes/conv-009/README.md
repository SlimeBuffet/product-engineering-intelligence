# CONV-009 — isolated OIDC client spike

This directory is a disposable protocol-evaluation harness for
[CONV-009](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/59).
It is not the production web authentication implementation.

## Run

Use the repository-pinned Node.js and npm versions:

```sh
npm install --prefix spikes/conv-009 --no-save --no-package-lock --ignore-scripts --no-audit --no-fund
node --test spikes/conv-009/test/*.test.mjs
```

The direct candidate version is pinned to `openid-client@6.9.1`. The isolated
package intentionally does not modify the root workspace manifest or lockfile.
If this candidate is selected after review, its dependency must be moved into
the appropriate production workspace and the repository lockfile regenerated
and committed as a separate change.

## What the harness proves

- OIDC metadata discovery from the issuer identifier.
- Authorization Code with S256 PKCE; the mock token endpoint verifies the
  submitted verifier against the challenge.
- Server-side transaction binding for state, PKCE verifier, and nonce.
- ID-token signature/issuer/audience/nonce validation through the client, including rejection of mismatched claims and an invalid signature.
- Single-use callback transaction consumption.
- Refresh-token rotation and rejection of a reused refresh token by the mock
  authorization server.

The test-only authorization server runs on loopback HTTP, uses an ephemeral
RSA signing key, and exists only inside the test process. The harness invokes
`allowInsecureRequests` solely to permit this local HTTP test server, and
explicitly enables `enableNonRepudiationChecks` so the mock ID-token signature
is verified despite the absence of TLS. Never carry `allowInsecureRequests`
into a production configuration. In production, keep HTTPS enforcement; decide
explicitly whether signature non-repudiation checks are also required, because
the library can rely on TLS server validation for ID Tokens received directly
from a TLS-secured token endpoint.

## Dynamic IdP credential reference (CONV-011)

The session-store test also writes a mock provider record containing only `issuer`, `client_id`, and a `client_secret_ref`. The runtime resolver reads the secret from an injected test secret-manager interface, creates an `openid-client` configuration with `client_secret_basic`, and the loopback issuer rejects token requests unless the resolved secret is correct. A rotation test changes the secret behind the same reference, confirms the old client configuration is rejected, and proves a newly resolved configuration succeeds. The test asserts that neither the original nor rotated raw secret is stored in the provider row.

This is a resolver-contract test, not a production KMS/Vault integration. Production still needs an approved secret-manager adapter, access policy, rotation/revocation behavior and audit controls.

## Explicit limits

This is not a live identity-provider smoke test and does not select an OIDC
provider. It does not implement a Next.js BFF, browser session cookie, shared
or durable transaction store, session digest, token encryption, CSRF/Origin
checks, trusted proxy configuration, egress controls, rate limiting, logout,
or multi-instance refresh locking. The in-memory transaction map is only a
test fixture; production callback state must be consumed atomically from a
shared store. The mock refresh endpoint demonstrates rotation semantics but
does not prove a provider's real rotation/reuse behavior.

A passing harness therefore supports only the library's protocol-level fit.
It cannot satisfy the independent BASE-009 security review or the live IdP
deployment gate.

## PostgreSQL session-store prototype (CONV-011)

The additional `session-store.test.mjs` file evaluates an application-owned PostgreSQL session/token store alongside the OIDC client. It is a disposable feasibility harness, not a production BFF.

It currently exercises:

- An opaque `__Host-pei_session` cookie with Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain.
- SHA-256 digest-only session lookup; the raw session token is not stored in PostgreSQL.
- AES-256-GCM encryption of the access/refresh/ID token set at rest, using a versioned test envelope and authenticated associated data bound to the session ID, principal key, issuer and subject.
- Compare-and-swap session-token rotation, with only one winner when two callers try to rotate the same old cookie concurrently.
- PostgreSQL advisory-lock serialization around real `openid-client.refreshTokenGrant` calls to a loopback mock issuer. Two concurrent calls consume successive refresh-token generations and persist the newest generation.
- A refresh compare-and-swap that refuses to persist a rotated token pair if the session expires or is revoked while the remote grant is in flight.
- User-wide revocation of all active sessions for a principal.

The encryption key ring is generated inside the test process. That proves the storage envelope and tamper-bound context, not production key management. Production must load versioned keys from KMS/Vault and test rotation/recovery. Refresh now writes a durable intent marker before the remote grant. If a later worker finds an unresolved marker, or the response is lost after the issuer consumes the one-use token, the session is marked `reauth_required` and lookup fails closed; the old refresh token is never replayed. This deliberately chooses interactive reauthentication over an unsafe blind retry. The new tests cover both process-restart and lost-response cases. It does not recover a rotated token that was never durably received, and real IdP recovery behavior remains provider-specific.

This harness still does not implement a browser BFF, CSRF/Origin middleware, trusted proxy handling, API authorization, production cookie integration, logout at the IdP, multi-instance deployment tests, audit logging or live IdP smoke. Its loopback HTTP mock and `allowInsecureRequests` remain test-only.
