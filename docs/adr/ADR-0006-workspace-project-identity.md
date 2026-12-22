# ADR-0006: Workspace and Project Identity

- Status: Accepted for the initial tenant and project model
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Workspace membership, project ownership, and repository metadata

## Context

PEI needs a tenant boundary for teams that may own multiple projects and repository connections. Project IDs and repository references must not be sufficient to cross workspace boundaries. The identity model must also stay independent of a specific authentication provider, while ensuring that callers cannot choose their own actor identity or gain access from an identifier alone.

## Decision

- A workspace is the tenant boundary. Every project belongs to exactly one workspace.
- Workspace creation and creator owner-membership creation are committed in one transaction.
- Actor IDs are opaque authenticated subject identifiers. They are not provided by request payloads and do not imply permission by themselves.
- Every workspace operation checks a membership row for the actor and workspace in the same transaction used for the operation.
- Reads by a non-member return NOT_FOUND to prevent workspace/project enumeration. A member with insufficient write role receives FORBIDDEN.
- Workspace roles are `owner`, `admin`, and `member`. Members can read and create projects; owner/admin can update projects and link repositories.
- Project queries always include workspace ID and project ID. Composite database constraints bind repository links to a matching project/workspace pair.
- Repository links store only credential-free HTTPS GitHub repository metadata. No access tokens, installation tokens, private keys, or webhook secrets are persisted in these rows.
- API routes accept actor identity only from a trusted authentication adapter/resolver. [PR #54](https://github.com/SlimeBuffet/product-engineering-intelligence/pull/54) contains the BASE-009 OIDC JWT access-token adapter and conversation-route integration. If it is not configured in development/test, the default resolver still fails closed with 401. Production startup requires complete OIDC issuer, audience, and JWKS configuration.

## Alternatives considered

- **Project-only tenancy:** rejected because membership, ownership, and policy need to apply consistently across all projects belonging to one workspace.
- **Client-supplied actor IDs:** rejected because request payloads are not an authentication boundary; actor identity must come from a trusted server-side resolver.
- **Row-level security as the only authorization layer:** rejected. Explicit membership checks and tenant predicates remain required in services; database row-level security may be evaluated as defense in depth.
- **Unscoped repository references:** rejected in favor of workspace/project-scoped queries and composite relational constraints.

## Schema

- `pei.workspaces`: workspace identity, unique slug and active/suspended state.
- `pei.workspace_memberships`: workspace/actor membership with unique membership per actor/workspace and constrained role.
- `pei.projects`: workspace-scoped project, unique slug per workspace.
- `pei.project_repositories`: provider and repository metadata with composite FK to workspace/project.

## Evidence and validation

- The initial identity design is expressed through workspace-owned projects, actor/workspace membership, constrained workspace roles, and composite workspace/project repository references described above.
- BASE-009 (#25) remains the authentication and authorization verification gate. PR #54 implements the OIDC resource-server adapter and route integration, but the independent security review and live identity-provider smoke test remain outstanding.
- Until those gates are completed and the change is merged, deployment must not rely on this implementation as a production authentication approval; protected routes remain fail-closed when the adapter is not configured.

## Consequences

- An opaque workspace ID is not an access token or authorization capability.
- Tenant isolation is enforced at the domain service and relational boundaries.
- Cross-workspace references fail at the relational layer even if an application bug supplies mismatched IDs.
- Future user accounts, SSO, and organization provisioning map to actor IDs via the auth module; this model does not couple to one identity provider.
- Row-level security may be evaluated as defense in depth; it does not replace service-level authorization and explicit tenant predicates.
