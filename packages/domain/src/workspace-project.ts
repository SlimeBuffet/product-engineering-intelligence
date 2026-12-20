import { randomUUID } from "node:crypto";

import {
  CONTRACT_VERSION,
  DomainEventEnvelopeSchema,
  OutboxEnvelopeSchema,
  ProjectCreatedEventPayloadSchema,
  ProjectRepositoryLinkedEventPayloadSchema,
  ProjectUpdatedEventPayloadSchema,
  parseContract,
  type DomainEventEnvelope,
  type OutboxEnvelope,
} from "@pei/contracts";

export type WorkspaceRole = "owner" | "admin" | "member";
export type WorkspaceStatus = "active" | "suspended";
export type ProjectStatus = "active" | "archived";
export type ProjectEventType =
  | "project.created"
  | "project.updated"
  | "project.repository_linked";

export interface WorkspaceRecord {
  id: string;
  name: string;
  slug: string;
  status: WorkspaceStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface WorkspaceMembershipRecord {
  id: string;
  workspaceId: string;
  actorId: string;
  role: WorkspaceRole;
  createdAt: Date;
}

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  status: ProjectStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectRepositoryRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  provider: "github";
  repositoryUrl: string;
  externalId: string | null;
  defaultBranch: string | null;
  createdAt: Date;
}

export interface WorkspaceInsert {
  id: string;
  name: string;
  slug: string;
  status: WorkspaceStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipInsert {
  id: string;
  workspaceId: string;
  actorId: string;
  role: WorkspaceRole;
  createdAt: Date;
}

export interface ProjectInsert {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  status: ProjectStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectUpdate {
  name?: string;
  description?: string | null;
  status?: ProjectStatus;
  updatedAt: Date;
}

export interface RepositoryInsert {
  id: string;
  workspaceId: string;
  projectId: string;
  provider: "github";
  repositoryUrl: string;
  externalId: string | null;
  defaultBranch: string | null;
  createdAt: Date;
}

export interface WorkspaceProjectTransaction {
  appendProjectEvent(event: DomainEventEnvelope): Promise<void>;
  enqueueOutboxMessage(message: OutboxEnvelope): Promise<void>;
  insertWorkspace(input: WorkspaceInsert): Promise<WorkspaceRecord>;
  insertMembership(input: MembershipInsert): Promise<WorkspaceMembershipRecord>;
  findMembership(
    workspaceId: string,
    actorId: string,
  ): Promise<WorkspaceMembershipRecord | null>;
  findWorkspace(workspaceId: string): Promise<WorkspaceRecord | null>;
  insertProject(input: ProjectInsert): Promise<ProjectRecord>;
  listProjects(workspaceId: string): Promise<ProjectRecord[]>;
  findProject(
    workspaceId: string,
    projectId: string,
  ): Promise<ProjectRecord | null>;
  updateProject(
    workspaceId: string,
    projectId: string,
    input: ProjectUpdate,
  ): Promise<ProjectRecord | null>;
  insertRepository(input: RepositoryInsert): Promise<ProjectRepositoryRecord>;
  listRepositories(
    workspaceId: string,
    projectId: string,
  ): Promise<ProjectRepositoryRecord[]>;
}

export interface WorkspaceProjectStore {
  transaction<TResult>(
    operation: (transaction: WorkspaceProjectTransaction) => Promise<TResult>,
  ): Promise<TResult>;
  listWorkspacesForActor(actorId: string): Promise<WorkspaceRecord[]>;
}

export type WorkspaceErrorCode = "NOT_FOUND" | "FORBIDDEN" | "CONFLICT";

export class WorkspaceProjectError extends Error {
  readonly code: WorkspaceErrorCode;
  readonly statusCode: number;

  constructor(code: WorkspaceErrorCode, message: string) {
    super(message);
    this.name = "WorkspaceProjectError";
    this.code = code;
    this.statusCode =
      code === "NOT_FOUND" ? 404 : code === "FORBIDDEN" ? 403 : 409;
  }
}

function requireNonBlank(
  value: string,
  field: string,
  maxLength: number,
): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new WorkspaceProjectError(
      "CONFLICT",
      `${field} must contain between 1 and ${maxLength} characters.`,
    );
  }
  return normalized;
}

function requireSlug(value: string): string {
  if (
    value.length < 2 ||
    value.length > 64 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
  ) {
    throw new WorkspaceProjectError(
      "CONFLICT",
      "Slug must be 2-64 lowercase letters, numbers, or hyphen-separated segments.",
    );
  }
  return value;
}

function requireActorId(actorId: string): string {
  const normalized = actorId.trim();
  if (!normalized || normalized.length > 128) {
    throw new WorkspaceProjectError(
      "FORBIDDEN",
      "An authenticated actor is required.",
    );
  }
  return normalized;
}

function canManageWorkspace(role: WorkspaceRole): boolean {
  return role === "owner" || role === "admin";
}

function requireGitHubRepositoryUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new WorkspaceProjectError(
      "CONFLICT",
      "Repository URL must be valid.",
    );
  }

  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== "github.com" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new WorkspaceProjectError(
      "CONFLICT",
      "Only credential-free HTTPS GitHub repository URLs can be linked.",
    );
  }

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length !== 2) {
    throw new WorkspaceProjectError(
      "CONFLICT",
      "Repository URL must identify a GitHub owner and repository.",
    );
  }

  const owner = segments[0];
  const repository = segments[1]?.replace(/\.git$/i, "");
  if (!owner || !repository) {
    throw new WorkspaceProjectError(
      "CONFLICT",
      "GitHub repository URL is incomplete.",
    );
  }

  return `https://github.com/${owner}/${repository}`;
}

export interface WorkspaceProjectServiceOptions {
  now?: () => Date;
  createId?: (
    prefix: "ws" | "mem" | "prj" | "rpl" | "evt" | "msg" | "cor",
  ) => string;
}

export class WorkspaceProjectService {
  private readonly now: () => Date;
  private readonly createId: (
    prefix: "ws" | "mem" | "prj" | "rpl" | "evt" | "msg" | "cor",
  ) => string;

  constructor(
    private readonly store: WorkspaceProjectStore,
    options: WorkspaceProjectServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.createId =
      options.createId ?? ((prefix) => `${prefix}_${randomUUID()}`);
  }

  private async appendProjectEvent(
    transaction: WorkspaceProjectTransaction,
    input: {
      workspaceId: string;
      projectId: string;
      eventType: ProjectEventType;
      occurredAt: Date;
      payload: Record<string, unknown>;
    },
  ): Promise<void> {
    switch (input.eventType) {
      case "project.created":
        parseContract(ProjectCreatedEventPayloadSchema, input.payload);
        break;
      case "project.updated":
        parseContract(ProjectUpdatedEventPayloadSchema, input.payload);
        break;
      case "project.repository_linked":
        parseContract(ProjectRepositoryLinkedEventPayloadSchema, input.payload);
        break;
    }

    const event = parseContract(DomainEventEnvelopeSchema, {
      schemaVersion: CONTRACT_VERSION,
      eventId: this.createId("evt"),
      eventType: input.eventType,
      occurredAt: input.occurredAt.toISOString(),
      workspace: { workspaceId: input.workspaceId },
      project: {
        workspaceId: input.workspaceId,
        projectId: input.projectId,
      },
      aggregateType: "project",
      aggregateId: input.projectId,
      correlationId: this.createId("cor"),
      payload: input.payload,
    });

    const message = parseContract(OutboxEnvelopeSchema, {
      schemaVersion: CONTRACT_VERSION,
      messageId: this.createId("msg"),
      event,
      enqueuedAt: input.occurredAt.toISOString(),
      attempt: 0,
    });

    await transaction.appendProjectEvent(event);
    await transaction.enqueueOutboxMessage(message);
  }

  async createWorkspace(
    actorId: string,
    input: { name: string; slug: string },
  ): Promise<WorkspaceRecord> {
    const ownerId = requireActorId(actorId);
    const name = requireNonBlank(input.name, "Workspace name", 120);
    const slug = requireSlug(input.slug);
    const now = this.now();

    return this.store.transaction(async (transaction) => {
      const workspace = await transaction.insertWorkspace({
        id: this.createId("ws"),
        name,
        slug,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });

      await transaction.insertMembership({
        id: this.createId("mem"),
        workspaceId: workspace.id,
        actorId: ownerId,
        role: "owner",
        createdAt: now,
      });

      return workspace;
    });
  }

  async listWorkspaces(actorId: string): Promise<WorkspaceRecord[]> {
    return this.store.listWorkspacesForActor(requireActorId(actorId));
  }

  async getWorkspace(
    actorId: string,
    workspaceId: string,
  ): Promise<WorkspaceRecord> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireMembership(transaction, workspaceId, actor);
      const workspace = await transaction.findWorkspace(workspaceId);
      if (!workspace) this.notFound();
      return workspace;
    });
  }

  async createProject(
    actorId: string,
    workspaceId: string,
    input: { name: string; slug: string; description?: string },
  ): Promise<ProjectRecord> {
    const actor = requireActorId(actorId);
    const name = requireNonBlank(input.name, "Project name", 120);
    const slug = requireSlug(input.slug);
    const description = input.description?.trim() || null;
    if (description && description.length > 2000) {
      throw new WorkspaceProjectError(
        "CONFLICT",
        "Project description is too long.",
      );
    }
    const now = this.now();

    return this.store.transaction(async (transaction) => {
      await this.requireMembership(transaction, workspaceId, actor);
      const workspace = await transaction.findWorkspace(workspaceId);
      if (!workspace || workspace.status !== "active") this.notFound();

      const project = await transaction.insertProject({
        id: this.createId("prj"),
        workspaceId,
        name,
        slug,
        description,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await this.appendProjectEvent(transaction, {
        workspaceId,
        projectId: project.id,
        eventType: "project.created",
        occurredAt: now,
        payload: { workspaceId, projectId: project.id },
      });
      return project;
    });
  }

  async listProjects(
    actorId: string,
    workspaceId: string,
  ): Promise<ProjectRecord[]> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireMembership(transaction, workspaceId, actor);
      const workspace = await transaction.findWorkspace(workspaceId);
      if (!workspace) this.notFound();
      return transaction.listProjects(workspaceId);
    });
  }

  async getProject(
    actorId: string,
    workspaceId: string,
    projectId: string,
  ): Promise<ProjectRecord> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireMembership(transaction, workspaceId, actor);
      const project = await transaction.findProject(workspaceId, projectId);
      if (!project) this.notFound();
      return project;
    });
  }

  async updateProject(
    actorId: string,
    workspaceId: string,
    projectId: string,
    input: {
      name?: string;
      description?: string;
      status?: "active" | "archived";
    },
  ): Promise<ProjectRecord> {
    const actor = requireActorId(actorId);
    const changes: ProjectUpdate = { updatedAt: this.now() };

    if (input.name !== undefined) {
      changes.name = requireNonBlank(input.name, "Project name", 120);
    }
    if (input.description !== undefined) {
      const description = input.description.trim();
      if (description.length > 2000) {
        throw new WorkspaceProjectError(
          "CONFLICT",
          "Project description is too long.",
        );
      }
      changes.description = description || null;
    }
    if (input.status !== undefined) changes.status = input.status;
    if (Object.keys(input).length === 0) {
      throw new WorkspaceProjectError(
        "CONFLICT",
        "At least one project field is required.",
      );
    }

    return this.store.transaction(async (transaction) => {
      const membership = await this.requireMembership(
        transaction,
        workspaceId,
        actor,
      );
      this.requireManager(membership.role);
      const project = await transaction.updateProject(
        workspaceId,
        projectId,
        changes,
      );
      if (!project) this.notFound();
      await this.appendProjectEvent(transaction, {
        workspaceId,
        projectId,
        eventType: "project.updated",
        occurredAt: changes.updatedAt,
        payload: {
          workspaceId,
          projectId,
          changedFields: Object.keys(input).sort(),
        },
      });
      return project;
    });
  }

  async linkRepository(
    actorId: string,
    workspaceId: string,
    projectId: string,
    input: {
      repositoryUrl: string;
      externalId?: string;
      defaultBranch?: string;
    },
  ): Promise<ProjectRepositoryRecord> {
    const actor = requireActorId(actorId);
    const repositoryUrl = requireGitHubRepositoryUrl(input.repositoryUrl);
    const now = this.now();

    return this.store.transaction(async (transaction) => {
      const membership = await this.requireMembership(
        transaction,
        workspaceId,
        actor,
      );
      this.requireManager(membership.role);
      const project = await transaction.findProject(workspaceId, projectId);
      if (!project) this.notFound();

      const repository = await transaction.insertRepository({
        id: this.createId("rpl"),
        workspaceId,
        projectId,
        provider: "github",
        repositoryUrl,
        externalId: input.externalId?.trim() || null,
        defaultBranch: input.defaultBranch?.trim() || null,
        createdAt: now,
      });
      await this.appendProjectEvent(transaction, {
        workspaceId,
        projectId,
        eventType: "project.repository_linked",
        occurredAt: now,
        payload: {
          workspaceId,
          projectId,
          repositoryId: repository.id,
        },
      });
      return repository;
    });
  }

  async listRepositories(
    actorId: string,
    workspaceId: string,
    projectId: string,
  ): Promise<ProjectRepositoryRecord[]> {
    const actor = requireActorId(actorId);
    return this.store.transaction(async (transaction) => {
      await this.requireMembership(transaction, workspaceId, actor);
      const project = await transaction.findProject(workspaceId, projectId);
      if (!project) this.notFound();
      return transaction.listRepositories(workspaceId, projectId);
    });
  }

  private async requireMembership(
    transaction: WorkspaceProjectTransaction,
    workspaceId: string,
    actorId: string,
  ): Promise<WorkspaceMembershipRecord> {
    const membership = await transaction.findMembership(workspaceId, actorId);
    if (!membership) this.notFound();
    return membership;
  }

  private requireManager(role: WorkspaceRole): void {
    if (!canManageWorkspace(role)) {
      throw new WorkspaceProjectError(
        "FORBIDDEN",
        "Workspace owner or admin permission is required.",
      );
    }
  }

  private notFound(): never {
    throw new WorkspaceProjectError(
      "NOT_FOUND",
      "Workspace or project was not found.",
    );
  }
}
