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
