# ADR-0008: Authentication and authorization baseline

- Status: Proposed pending independent security review and live identity-provider smoke test
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: OIDC JWT authentication and workspace/project authorization
- Related task: BASE-009

## Context

The API must authenticate callers and authorize workspace/project operations without trusting client-supplied actor IDs, prompts, or frontend state. The identity provider must remain replaceable, and the domain layer must continue to own workspace membership and role decisions.

The repository exposes a Fastify API and workspace/project service. BASE-009 now provides a provider-neutral `AuthAdapter` contract and an OIDC JWT access-token verifier. The API server constructs the verifier from validated environment configuration and passes it to protected workspace/project routes; the domain service continues to enforce membership and resource scope. Development and test environments may omit an identity provider for local health checks, but protected routes remain fail-closed with 401.

## Decision

Introduce `@pei/auth` as a transport-neutral authentication adapter boundary.

The first adapter is an OAuth JWT access-token resource-server verifier implementing the [RFC 9068 JWT access-token profile](https://www.rfc-editor.org/rfc/rfc9068.html):

- Accept only compact JWT credentials in the HTTP `Authorization: Bearer` header.
- Require the JOSE `typ` header to be `at+jwt` or `application/at+jwt`; reject ordinary `JWT` tokens so OIDC ID tokens cannot be confused with API access tokens.
- Verify the JWT signature against a configured remote JWKS endpoint.
- Validate the exact issuer string, API audience, and required RFC 9068 claims `sub`, `client_id`, `jti`, `iat`, and `exp`, including expiration, maximum token age, and bounded clock tolerance.
- Support asymmetric `RS256` and `ES256` signatures, with `RS256` always retained in the verifier allowlist as required by RFC 9068.
- Cache remote JWKS keys with a configurable freshness window (default five minutes, bounded to 30 seconds–one hour) and bound the network fetch timeout. A removed key may remain trusted until its cached set expires.
- Fetch JWKS with redirects disabled (`redirect: error`) so the configured trust endpoint cannot silently redirect key retrieval to another host. Deployment must additionally enforce outbound egress allowlists; application URL validation does not prevent DNS rebinding or a misconfigured trusted host from resolving to a private/link-local destination.
- Derive an opaque internal actor ID from SHA-256(`issuer + NUL + subject`). This scopes subjects to their issuer and avoids using email or arbitrary profile claims as the durable actor identifier.
- Return normalized identity metadata only. The authentication package does not depend on Fastify, the database, workspace roles, or provider-specific SDKs.

The API composes this adapter. In production, `buildApp()` requires the `AuthAdapter` for protected workspace routes and rejects custom `resolveActor` overrides, even when an adapter is also supplied. The custom resolver seam remains available only outside production for controlled tests/development. Workspace/project services continue to verify membership and role permissions server-side. JWT scopes are metadata only; they do not grant workspace membership or replace database authorization.

## Environment policy

- Configure `AUTH_ISSUER`, `AUTH_AUDIENCE`, and `AUTH_JWKS_URL` together.
- Production startup fails when the required OIDC configuration is absent or incomplete.
- Development/test may omit OIDC configuration so health checks and local tests can run, but workspace/project routes continue to fail closed with 401.
- Non-loopback issuer and JWKS URLs must use HTTPS. HTTP is permitted only for explicit loopback development/test endpoints.
- Token age, clock tolerance, JWKS timeout, JWKS cache age, and accepted algorithms are bounded by configuration validation. The JWKS cache defaults to five minutes and can be configured from 30 seconds to one hour; during that period, a removed signing key may remain trusted until the cached set expires.

## Credential and failure policy

- Do not accept bearer tokens in cookies, query parameters, request bodies, or custom actor headers.
- Do not log authorization headers, JWT contents, access/refresh tokens, or raw identity-provider error responses.
- Tokens with missing or incorrect RFC 9068 type/required claims, invalid, expired, wrong-issuer, wrong-audience, wrong-algorithm, and invalid-signature tokens return an unauthenticated result.
- An unavailable or unreachable JWKS endpoint, including a redirect response, raises a safe service-unavailable error. The API fails closed and never falls back to an unverified actor.
- The API returns generic error envelopes without token, claim, URL, or upstream response details.

## Authorization model

- The verified issuer/subject becomes the authenticated actor identity.
- Workspace membership is checked by the existing domain service and PostgreSQL adapter for every protected operation.
- Project reads and writes include both workspace ID and project ID.
- Owners/admins may update projects and link repository metadata; members retain the existing read/create permissions.
- A workspace ID supplied by a client is a resource selector, never proof of authorization.

## Alternatives considered

### Provider-specific SDK integration in API handlers

Rejected because it couples routes and business services to one identity provider, complicates testing, and leaks vendor-specific token claims across the codebase.

### Trusting a client-supplied actor ID

Rejected because headers and request payloads are caller-controlled and can be trivially spoofed.

### Cookie-backed application sessions in the initial API

Deferred. The current application has no browser login/session lifecycle. Adding cookie sessions requires explicit HttpOnly/Secure/SameSite, CSRF, origin, rotation, logout/revocation, and session-store decisions. The `AuthAdapter` interface allows a future session adapter without changing authorization services.

### Local development bypass identity

Rejected. No synthetic actor or debug header is enabled. Development can run health endpoints without an IdP, but protected workspace routes remain 401 until a real verifier is configured or tests inject a trusted adapter.

## Consequences

Positive:

- Identity provider is replaceable behind one interface.
- Workspace/project authorization remains independent of token vendor and claims.
- User-controlled actor IDs cannot grant access.
- Production cannot start with missing OIDC trust configuration.
- JWKS outages fail closed with a sanitized 503 response.

Limitations:

- This is a resource-server verifier, not a hosted login/signup UI or token issuer.
- The initial API uses Bearer access tokens; browser cookie sessions are deferred.
- Account linking, invitations, MFA policy, and identity-provider administration remain separate tasks.
- Issuer/subject mapping is deterministic but does not yet provide user-facing account linking across multiple providers.

## Deployment validation

A provider-neutral deployment procedure is maintained in [BASE-009 Identity Provider Smoke Test](../security/BASE-009-IDP-SMOKE-TEST.md). It covers production configuration, a real RFC 9068 access token, negative-token rejection, workspace isolation, JWKS rotation, and JWKS outage behavior. This procedure is not yet recorded as executed; the selected provider, deployment, issuer, and rotation evidence must be attached before this ADR can be accepted.

## Validation evidence

- Unit tests cover RFC 9068 token typing and required claims, ID-token rejection, valid signatures, exact issuer/audience/expiry validation, invalid signatures, algorithm rejection, malformed credentials, production configuration, URL policy, JWKS cache-age bounds, JWKS redirect rejection, key removal after cache expiry, and JWKS failure handling.
- API tests cover Bearer adapter wiring, fail-closed behavior, caller-supplied actor-header rejection, and safe 503 responses.
- Existing domain and PostgreSQL integration tests cover workspace membership, role permissions, and cross-tenant read/write rejection.
- CI must pass formatting, architecture boundaries, type checks, tests, migration checks, and builds before this ADR is accepted.
