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

- Every request has authenticated actor and workspace context.
- Every database query is scoped to authorized workspace/project IDs.
- Apply least privilege to users, agents, tools, and workers.
- Define role and resource permissions; consider ABAC/ReBAC only where needed.
- Do not rely on prompt instructions as an authorization mechanism.
- Service-to-service identities use short-lived credentials where supported.

## 3. Tool execution

- Use explicit tool allowlists per task.
- Validate tool arguments against schemas.
- Separate read, write, execute, network, and deployment permissions.
- Record who/what requested each action and why.
- Require approval for destructive, external, or production-impacting actions.
- Reject unrecognized tool names and unsupported capabilities.
- Enforce idempotency for retried actions.

## 4. Secrets

- Store provider and repository credentials in a secret manager or encrypted secret store.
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
