# ADR-0006: Workspace and Project Identity

- Status: Accepted for the initial tenant and project model
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: Workspace membership, project ownership, and repository metadata

## Decision

- A workspace is the tenant boundary. Every project belongs to exactly one workspace.
- Workspace creation and creator owner-membership creation are committed in one transaction.
- Actor IDs are opaque authenticated subject identifiers. They are not provided by request payloads and do not imply permission by themselves.
- Every workspace operation checks a membership row for the actor and workspace in the same transaction used for the operation.
- Reads by a non-member return NOT_FOUND to prevent workspace/project enumeration. A member with insufficient write role receives FORBIDDEN.
- Workspace roles are `owner`, `admin`, and `member`. Members can read and create projects; owner/admin can update projects and link repositories.
- Project queries always include workspace ID and project ID. Composite database constraints bind repository links to a matching project/workspace pair.
- Repository links store only credential-free HTTPS GitHub repository metadata. No access tokens, installation tokens, private keys, or webhook secrets are persisted in these rows.
- API routes accept actor identity only from an injected trusted resolver. Until authentication is implemented in BASE-009, the default resolver fails closed with 401.

## Schema

- `pei.workspaces`: workspace identity, unique slug and active/suspended state.
- `pei.workspace_memberships`: workspace/actor membership with unique membership per actor/workspace and constrained role.
- `pei.projects`: workspace-scoped project, unique slug per workspace.
- `pei.project_repositories`: provider and repository metadata with composite FK to workspace/project.

## Consequences

- An opaque workspace ID is not an access token or authorization capability.
- Tenant isolation is enforced at the domain service and relational boundaries.
- Cross-workspace references fail at the relational layer even if an application bug supplies mismatched IDs.
- Future user accounts, SSO, and organization provisioning map to actor IDs via the auth module; this model does not couple to one identity provider.
- Row-level security may be evaluated as defense in depth; it does not replace service-level authorization and explicit tenant predicates.
