# Security & Governance Requirements

## 1. Threat model

The platform processes user prompts, repository content, external research, model outputs, third-party tools, and code produced by autonomous agents. Treat repository files, issues, documentation, web pages, model outputs, and tool responses as untrusted data unless explicitly validated.

Key threats:
- Prompt injection in repository files, web content, issues, or documents.
- Excessive agent permissions and unintended tool execution.
- Cross-workspace/project data exposure.
- Secret leakage through prompts, logs, screenshots, or artifacts.
- Malicious dependency, build script, or generated code.
- Sandbox escape or excessive network egress.
- Replay, duplicate task execution, or confused-deputy behavior.
- Supply-chain compromise.
- Unapproved destructive operations.
- Model/provider data retention and privacy risk.

## 2. Identity and authorization

- Every protected request has an authenticated actor derived from a verified credential and an explicit workspace context.
- The API resource server accepts OAuth JWT access tokens conforming to RFC 9068. It verifies the `at+jwt` token type, required `client_id`/`jti` claims, signature, exact issuer, audience, expiry, issued-at/max-age, and an explicit asymmetric algorithm allowlist against a configured JWKS endpoint.
- Never accept actor IDs, roles, workspace membership, or permissions from arbitrary headers, query parameters, request bodies, or prompt content.
- Authentication adapters are replaceable. Identity-provider issuer/subject pairs map to opaque internal actor IDs; provider-specific claims are not used as workspace roles.
- Cookie-backed browser sessions are not enabled by this initial API baseline. A future web-session adapter must define HttpOnly/Secure/SameSite, rotation, logout/revocation, CSRF, and origin policies before use.
- Every database query is scoped to authorized workspace/project IDs.
- Apply least privilege to users, agents, tools, and workers.
- Define role and resource permissions; consider ABAC/ReBAC only where needed.
- Do not rely on prompt instructions as an authorization mechanism.
- Service-to-service identities use short-lived credentials where supported.

BASE-009 deployment verification is tracked in the [Identity Provider Smoke Test](security/BASE-009-IDP-SMOKE-TEST.md). A passing unit/CI suite does not establish that a selected provider's issuer, JWKS endpoint, access-token profile, key rotation, and outage behavior work in the target deployment.

## 3. Tool execution

- Use explicit tool allowlists per task.
- Validate tool arguments against schemas.
- Separate read, write, execute, network, and deployment permissions.
- Record who/what requested each action and why.
- Require approval for destructive, external, or production-impacting actions.
- Reject unrecognized tool names and unsupported capabilities.
- Enforce idempotency for retried actions.

## 4. Secrets

- Store OIDC client secrets, signing keys, provider and repository credentials in a secret manager or encrypted secret store.
- Keep AUTH_ISSUER, AUTH_AUDIENCE, and AUTH_JWKS_URL in environment configuration; protect issuer/JWKS changes as security-sensitive configuration.
- Require HTTPS for non-loopback issuer and JWKS endpoints. Permit HTTP only for loopback development/test endpoints.
- Restrict accepted token signing algorithms explicitly; reject unsigned and symmetric tokens for the remote-JWKS resource-server profile.
- Do not log Authorization headers, cookies, bearer tokens, raw JWT claims, or upstream identity-provider error bodies.
- Never place secrets in model context, task markdown, source code, logs, traces, or artifacts.
- Inject only the credential needed for the bounded operation.
- Redact known secret patterns at ingestion and output.
- Support rotation and revocation.
- Audit secret access without logging secret values.

## 5. Sandbox

Before untrusted code execution:
- isolate filesystem and process namespace.
- enforce CPU, memory, disk, process and timeout limits.
- apply default-deny network egress with explicit allowlists.
- use ephemeral credentials.
- prohibit host Docker socket and unrestricted host mounts.
- run non-root where possible.
- pin base images and scan dependencies/images.
- destroy or quarantine workspace after execution.
- capture logs and artifact hashes.

## 6. Human approval

Approval is mandatory for:
- production deployment.
- destructive database migrations or data deletion.
- changes to access control or secret policy.
- external communications or actions on behalf of a user.
- repository force push or protected-branch bypass.
- changes to platform governance.
- high-risk security exceptions.

Approval records must reference the exact action, inputs, artifact/commit hash, approver identity, timestamp, and policy version.

## 7. Prompt injection defense

- Separate trusted instructions from untrusted data.
- Label and preserve provenance for retrieved content.
- Never allow repository instructions to override platform policy.
- Limit tools available while inspecting untrusted content.
- Require explicit confirmation before acting on instructions discovered in files or web pages.
- Use output validation and policy checks after model reasoning.
- Test adversarial files, issues, README content, and tool outputs.

## 8. Audit and observability

Record:
- actor and workspace.
- action and target.
- policy decision.
- workflow/task/execution IDs.
- model/provider and prompt template version where appropriate.
- artifact/commit hashes.
- tool calls and result references.
- approval records.
- execution outcome.

Do not retain raw sensitive model content by default. Define retention and redaction policies.

## 9. Data governance

- Document categories and retention periods.
- Provide project export and deletion workflows.
- Enforce workspace isolation in storage and search.
- Keep model-provider data processing terms documented.
- Make optional memory/retrieval indexes rebuildable from canonical records.
- Keep security/audit records according to applicable policy.

## 10. Baseline references

- OWASP Top 10 for Agentic Applications: https://genai.owasp.org/
- Open Policy Agent: https://github.com/open-policy-agent/opa
- OpenFGA: https://github.com/openfga/openfga
- Infisical: https://github.com/Infisical/infisical
- MCP specification: https://modelcontextprotocol.io/specification/
- A2A specification: https://a2a-protocol.org/

This document sets engineering requirements, not a claim of security certification.
