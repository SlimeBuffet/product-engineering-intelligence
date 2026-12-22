# CONV-010 — Better Auth OIDC/session parity spike

This is an isolated integration spike for [CONV-010](https://github.com/SlimeBuffet/product-engineering-intelligence/issues/61). It is intentionally not wired into an application workspace and does not modify the root lockfile.

## Run

Use the repository-pinned Node.js/npm toolchain and a disposable PostgreSQL database:

```sh
npm install --prefix spikes/conv-010 --no-save --no-package-lock --ignore-scripts --no-audit --no-fund
node --test spikes/conv-010/test/*.test.mjs
```

Pinned packages:

- `better-auth@1.7.31`
- `@better-auth/sso@1.7.31`
- `pg@8.23.1`

The SSO plugin is a separate package. The prototype uses a statically configured `defaultSSO` provider and disables runtime provider registration (`providersLimit: 0`). It does not use the SSO provider table to store a client secret.

## What the harness exercises

- Real Better Auth SSO handler with a local mock OIDC issuer.
- Authorization Code + PKCE S256 and state. The current Better Auth code-flow request does not include `nonce`, which is optional for `response_type=code` in OIDC.
- ID-token issuer/audience/signature checks and UserInfo subject matching. Nonce binding is reported as a library behavior gap: the tested code flow omits a nonce request parameter.
- Single-use callback behavior.
- Database-backed sessions, session cookie attributes and revocation.
- OAuth token encryption using `account.encryptOAuthTokens: true`, verified by querying PostgreSQL for plaintext test credentials.
- Refresh-token rotation through Better Auth's account refresh API and the mock token endpoint.
- CSRF/Origin rejection on a state-changing authenticated sign-out request.
- A check that separates the signed cookie value (`token.signature`) from the underlying session token, then determines whether PostgreSQL stores the raw token or its SHA-256 digest. ADR-0009 requires the digest-only form.

The mock server runs on loopback HTTP, uses an ephemeral RSA key, and never represents a live identity provider. The app origin is synthetic and requests are passed directly to Better Auth's Request handler; no real browser or TLS termination is exercised.

## Known limits

- The test checks the emitted `__Host-pei_session` Set-Cookie attributes, but does not prove browser enforcement under a real TLS terminator/proxy. The spike disables Better Auth's automatic secure-cookie prefix and explicitly sets `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, and no `Domain` so the cookie name matches ADR-0009.
- The mock does not prove DNS rebinding resistance or production egress isolation. Better Auth's SSO discovery checks trusted origins/private hosts, but its current documentation says resolved addresses are not pinned for later requests.
- Better Auth core's `auth.api.refreshToken` returns `PROVIDER_NOT_SUPPORTED` for accounts created by its SSO plugin in this tested configuration. A custom refresh adapter or another supported integration path is required; mock refresh-token rotation is therefore not claimed as supported by the framework.
- The test determines whether the session table stores the underlying raw token or a digest. A raw-token result is a gap against ADR-0009, even though the browser cookie includes a separate signature.
- It does not prove production multi-instance refresh serialization, provider-specific refresh-token replay handling, secret-manager integration, key rotation under live traffic, BFF route allowlisting, or exact Host/proxy header policy.
- The SSO plugin's documentation states that dynamic-provider `oidcConfig` is stored as JSON including the client secret without encryption. This spike avoids that path by using `defaultSSO`; dynamic registration must not be enabled without a separate protected-secret design.
- Better Auth's `account.encryptOAuthTokens` is enabled for this test, but its cryptographic key-management/rotation properties still need a separate ADR-0009 review.

Passing CI proves only the tested mock integration and database behavior. It does not complete CONV-007, select Better Auth for production, satisfy the BASE-009 independent security review, or replace the live IdP smoke test.

## CI evidence — 2026-12-22

[CI #432](https://github.com/SlimeBuffet/product-engineering-intelligence/actions/runs/50997578350) passed on exact PR head `657df0ba77ca6df94bade4acc24f71d9b427e02a`.

The 10 Better Auth integration tests passed. Key observations:

- The mock Authorization Code request includes state and S256 PKCE, but no `nonce` parameter.
- The exact `__Host-pei_session` name and Secure/HttpOnly/SameSite=Lax/Path=/ attributes (without Domain) are emitted by the handler when `useSecureCookies: false` and the cookie's `secure: true` attribute is explicitly configured. Real browser/proxy enforcement remains untested.
- OAuth access and refresh tokens are not stored as the mock plaintext credentials when `account.encryptOAuthTokens: true`.
- The signed cookie contains a token and signature, but PostgreSQL's session table stores the underlying raw token. The test reports `CONV010_SESSION_TOKEN_STORAGE=RAW_TOKEN`; this is not SHA-256 digest-only storage and does not meet ADR-0009.
- Untrusted Origin on sign-out is rejected, callback replay and invalid issuer/audience/signature are redirected to error handlers, and sign-out revokes the session.
- Better Auth core `auth.api.refreshToken` returns `PROVIDER_NOT_SUPPORTED` for the SSO plugin account. The framework does not provide the tested core refresh path for these SSO accounts.

The existing repository checks also passed: 52/52 unit tests, 5/5 PostgreSQL integration tests, 5/5 Playwright tests and 7/7 openid-client mock tests, plus formatting, documentation, architecture, TypeScript, migration and build checks.

## Evaluation conclusion

Better Auth is a stronger out-of-the-box session framework than the low-level `openid-client` candidate, but this version/configuration has two confirmed ADR-0009 gaps: raw session token persistence and unsupported core refresh for SSO-plugin accounts. The Authorization Code flow also omits nonce; OIDC Core permits nonce to be optional for code flow, but ADR-0009 currently specifies nonce binding, so that policy needs an explicit decision.

This spike is complete as a comparative experiment only. It is not a live IdP validation, browser-through-production-proxy test, independent security review, or production implementation. No library/provider is selected.
