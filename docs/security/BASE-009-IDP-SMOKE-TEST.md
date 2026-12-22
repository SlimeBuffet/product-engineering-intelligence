# BASE-009: Identity Provider Deployment Smoke Test

- Status: **NOT RUN**
- Scope: production-like deployment of the `@pei/auth` RFC 9068 resource-server adapter
- Related decision: [ADR-0008](../adr/ADR-0008-authentication-and-authorization.md)
- Related implementation: [PR #40](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/40)

This checklist verifies the integration against the identity provider actually selected for deployment. Local JWKS unit tests and passing CI do not replace this exercise.

## 1. Required inputs

Record these before testing:

- Identity provider and environment (staging or production).
- Exact issuer identifier returned in the access token's `iss` claim.
- API audience expected in the access token's `aud` claim.
- Provider JWKS URL used to publish public signing keys.
- Test client authorized to request access tokens for this API.
- Test users: one with workspace membership and one without membership in the target workspace.
- Deployment URL and the exact application commit SHA.

Do not put client secrets, private signing keys, access tokens, refresh tokens, or full JWT contents in this document, GitHub issues, CI logs, or chat.

## 2. Configure the resource server

Set the following environment values in the deployment secret/configuration system. Replace placeholders with the provider's actual values; do not copy example values blindly.

```dotenv
NODE_ENV=production
AUTH_ISSUER=https://<issuer-from-provider>
AUTH_AUDIENCE=<api-audience>
AUTH_JWKS_URL=https://<provider-jwks-endpoint>
AUTH_ALLOWED_ALGORITHMS=RS256,ES256
AUTH_MAX_TOKEN_AGE_SECONDS=3600
AUTH_CLOCK_TOLERANCE_SECONDS=5
AUTH_JWKS_TIMEOUT_MS=5000
AUTH_JWKS_CACHE_MAX_AGE_MS=300000
```

Production requires HTTPS for both issuer and JWKS URLs, and the issuer must not contain query parameters. The JWKS URL must not contain embedded credentials or a fragment. The issuer value must exactly match the token's `iss` claim, including path and case. JWKS retrieval refuses HTTP redirects; configure a direct canonical JWKS URL. Enforce outbound network allowlists at the deployment layer because URL validation does not prevent DNS rebinding or access to private/link-local destinations.

The API is a resource server: it verifies access tokens using public JWKS keys. It does not need the provider's private signing key. Do not add a client secret unless a separately designed feature explicitly requires one.

## 3. Provider preflight

1. Confirm the provider's metadata identifies the expected issuer and JWKS URI.
2. Fetch the configured JWKS URL from the same network environment as the API and confirm it returns a direct HTTP 200 response without a redirect. When the provider advertises a redirecting URL, configure the canonical JWKS endpoint that serves the key set directly.
3. Confirm the response is valid JSON with a `keys` array containing public signing keys for the configured algorithms.
4. Confirm deployment egress policy permits the API to reach only the expected identity-provider/JWKS destinations required by the service. Do not rely on URL validation alone to prevent access to private, link-local, or metadata endpoints.
5. Record the public `kid` values and algorithms. Never export or record private key material.
6. Obtain a test access token for this API. Inspect its claims locally in a secure environment and confirm:
   - JOSE `typ` is `at+jwt` or `application/at+jwt`.
   - `alg` is in the resource-server allowlist.
   - `iss` exactly matches `AUTH_ISSUER`.
   - `aud` includes `AUTH_AUDIENCE`.
   - `sub`, `client_id`, `jti`, `iat`, and `exp` are present and correctly typed.
   - The token is currently valid and within the configured maximum age.

A successful `/health/ready` response checks the configured database dependency; it does not prove that the API can reach or validate the identity provider's JWKS endpoint. The first real token verification is required to exercise that path.

## 4. Positive and negative request tests

Set `API_BASE_URL` to the deployed API URL and keep `ACCESS_TOKEN` in a secure local shell only.

Liveness:

```sh
curl --fail "$API_BASE_URL/health/live"
```

Unauthenticated access to a protected route must fail closed:

```sh
curl -i "$API_BASE_URL/v1/workspaces"
```

Expected result: HTTP 401 with the generic `UNAUTHENTICATED` error envelope.

A valid provider-issued access token must authenticate:

```sh
curl -i \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  "$API_BASE_URL/v1/workspaces"
```

Expected result: the authenticated user's workspace list only.

Repeat using test credentials/tokens for each negative case. Each must be rejected without disclosing token or upstream details:

- OIDC ID token or ordinary `typ=JWT` token instead of an RFC 9068 access token.
- Wrong issuer or wrong API audience.
- Expired token.
- Token older than `AUTH_MAX_TOKEN_AGE_SECONDS`, even if its `exp` has not passed.
- Invalid signature or unknown signing key.
- Missing required `sub`, `client_id`, or `jti` claim.
- Unsupported or symmetric signing algorithm.

Expected result for invalid credentials: HTTP 401. A JWKS network failure is different: the API must return a generic HTTP 503 and must never fall back to an actor ID from a request header.

## 5. Workspace isolation

Use two real test identities and at least two workspaces:

1. Identity A accesses a workspace where it has membership; confirm only permitted workspace/project data is returned.
2. Identity B, which has no membership in that workspace, attempts the same read.
3. Identity B attempts a project update and a repository-link operation in that workspace.
4. Confirm the unauthorized requests are denied and no database records changed.

The exact denial status may be 403 or 404 according to the API's resource-disclosure policy. The invariant is that no protected data is returned and no write succeeds.

## 6. Signing-key rotation

Perform this only in a staging/test tenant with provider-approved test signing keys.

1. Start with the current public signing key and successfully authenticate a token signed by it. This primes the adapter's JWKS cache.
2. Publish an overlapping JWKS containing both the old and new public signing keys.
3. Obtain tokens signed by both keys. Confirm the existing adapter accepts the new key after its unknown-`kid` refresh and continues to accept the old key during the overlap.
4. Stop issuing tokens with the old key and remove it from the published JWKS after the provider's overlap policy allows.
5. After the resource server's cached JWKS expires (default five minutes; configurable via `AUTH_JWKS_CACHE_MAX_AGE_MS`), verify that a token signed only by the removed key is rejected, while a token signed by the new key remains accepted.
6. Record the old/new `kid` values, overlap interval, configured cache age, and observed rejection time. Do not record tokens or private keys.

A removed key can remain trusted until the resource server refreshes its cached JWKS. The configured cache age is therefore part of the key-revocation policy, not just a performance setting.

### Emergency response to a compromised signing key

The adapter creates one in-memory JOSE `RemoteJWKSet` resolver per API process. It does not currently expose an authenticated operator endpoint or administrative command to force that resolver to reload its cache.

For an emergency key-compromise response:

1. Stop issuing tokens with the compromised key and remove its public JWK from the provider's published JWKS.
2. Start a rolling restart/redeployment of **all** API instances so each process discards its in-memory JWKS cache and creates a fresh resolver. Drain old instances completely; restarting only one replica leaves the other replicas' cached keys trusted until their cache expires.
3. Confirm each replacement instance can fetch the current JWKS directly. If the JWKS endpoint is unreachable, authentication must fail closed with HTTP 503; do not restore traffic by accepting the old cached key.
4. Keep the API unavailable or remove it from traffic if the provider cannot publish a trustworthy key set quickly enough. Do not treat a successful health/readiness response as proof that JWKS was refreshed.
5. Record the compromised and replacement `kid` values, provider key-removal time, restart completion time for every replica, and the first observed rejection of the old key. Never record tokens or private key material.

Changing `AUTH_JWKS_CACHE_MAX_AGE_MS` also requires restarting the API processes because the resolver policy is configured at process startup. A shorter cache age reduces the normal revocation window but is not a substitute for the emergency restart procedure.

The pinned JOSE library exposes a resolver-level `reload()` operation, but this application does not currently expose it to operators. Do not add a public or unauthenticated refresh route: an attacker could use forced reloads to create upstream load or make authentication unavailable. A future operator-triggered refresh feature would need privileged access, audit logging, and rate limiting.

## 7. JWKS outage behavior

In staging, temporarily make the JWKS endpoint unreachable or use a controlled test endpoint outage:

- A request with a well-formed token that requires a key fetch must receive HTTP 503 with a generic error envelope.
- No request may be authorized using caller-supplied actor headers or any development bypass.
- Logs must not contain the bearer token, raw JWT claims, or upstream response body.
- Restore the provider endpoint and confirm authentication recovers after the bounded fetch/cooldown behavior.

Do not simulate an outage by disrupting a production identity provider.

## 8. Evidence record

Attach a completed record to the deployment ticket or BASE-009 issue:

| Field | Value |
| --- | --- |
| Provider / environment | NOT RECORDED |
| API deployment URL | NOT RECORDED |
| Application commit SHA | NOT RECORDED |
| Issuer identifier | NOT RECORDED |
| API audience | NOT RECORDED |
| JWKS public key IDs / algorithms | NOT RECORDED |
| Positive access-token test | NOT RUN |
| Negative-token tests | NOT RUN |
| Workspace isolation tests | NOT RUN |
| Old/new signing-key overlap | NOT RUN |
| Removed-key rejection after cache expiry | NOT RUN |
| JWKS outage / recovery | NOT RUN |
| Operator / execution date | NOT RECORDED |

Do not mark this runbook complete until the results are captured. Passing repository CI alone must not change the status from **NOT RUN**.
