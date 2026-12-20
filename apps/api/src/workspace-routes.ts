import type { FastifyInstance, FastifyRequest } from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Type from "typebox";

import {
  ApiErrorEnvelopeSchema,
  CONTRACT_VERSION,
  CreateProjectInputSchema,
  CreateWorkspaceInputSchema,
  IdentifierSchema,
  LinkProjectRepositoryInputSchema,
  ProjectRepositorySchema,
  ProjectSchema,
  UpdateProjectInputSchema,
  WorkspaceSchema,
} from "@pei/contracts";
import type { WorkspaceProjectService } from "@pei/domain";

export interface AuthenticatedActor {
  actorId: string;
}

export type ResolveActor = (
  request: FastifyRequest,
) => Promise<AuthenticatedActor | null>;

export interface WorkspaceRouteOptions {
  service: WorkspaceProjectService;
  resolveActor: ResolveActor;
}

const WorkspaceParamsSchema = Type.Object(
  { workspaceId: IdentifierSchema },
  { additionalProperties: false },
);

const ProjectParamsSchema = Type.Object(
  {
    workspaceId: IdentifierSchema,
    projectId: IdentifierSchema,
  },
  { additionalProperties: false },
);

const WorkspaceResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspace: WorkspaceSchema,
  },
  { additionalProperties: false },
);

const WorkspaceListResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    workspaces: Type.Array(WorkspaceSchema),
  },
  { additionalProperties: false },
);

const ProjectResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    project: ProjectSchema,
  },
  { additionalProperties: false },
);

const ProjectListResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    projects: Type.Array(ProjectSchema),
  },
  { additionalProperties: false },
);

const RepositoryResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    repository: ProjectRepositorySchema,
  },
  { additionalProperties: false },
);

const RepositoryListResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONTRACT_VERSION),
    repositories: Type.Array(ProjectRepositorySchema),
  },
  { additionalProperties: false },
);

function serializeWorkspace(workspace: Awaited<ReturnType<WorkspaceProjectService["createWorkspace"]>>) {
  return {
    schemaVersion: CONTRACT_VERSION,
    workspaceId: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    status: workspace.status,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
  };
}

function serializeProject(project: Awaited<ReturnType<WorkspaceProjectService["createProject"]>>) {
  return {
    schemaVersion: CONTRACT_VERSION,
    workspaceId: project.workspaceId,
    projectId: project.id,
    name: project.name,
    slug: project.slug,
    ...(project.description ? { description: project.description } : {}),
    status: project.status,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

function serializeRepository(
  repository: Awaited<ReturnType<WorkspaceProjectService["linkRepository"]>>,
) {
  return {
    schemaVersion: CONTRACT_VERSION,
    workspaceId: repository.workspaceId,
    projectId: repository.projectId,
    repositoryId: repository.id,
    provider: repository.provider,
    repositoryUrl: repository.repositoryUrl,
    ...(repository.externalId ? { externalId: repository.externalId } : {}),
    ...(repository.defaultBranch ? { defaultBranch: repository.defaultBranch } : {}),
    createdAt: repository.createdAt.toISOString(),
  };
}

function unauthorized(requestId: string) {
  return {
    schemaVersion: CONTRACT_VERSION,
    error: {
      code: "UNAUTHENTICATED" as const,
      message: "Authentication is required.",
      requestId,
    },
  };
}

export function registerWorkspaceProjectRoutes(
  app: FastifyInstance,
  options: WorkspaceRouteOptions,
): void {
  const routes = app.withTypeProvider<TypeBoxTypeProvider>();

  const actorFor = async (
    request: FastifyRequest,
    reply: Parameters<Parameters<typeof routes.get>[2]>[1],
  ): Promise<AuthenticatedActor | null> => {
    const actor = await options.resolveActor(request);
    if (!actor?.actorId?.trim()) {
      await reply.code(401).send(unauthorized(request.id));
      return null;
    }
    return actor;
  };

  routes.get(
    "/v1/workspaces",
    {
      schema: {
        tags: ["workspaces"],
        summary: "List workspaces available to the authenticated actor",
        response: {
          200: WorkspaceListResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const workspaces = await options.service.listWorkspaces(actor.actorId);
      return {
        schemaVersion: CONTRACT_VERSION,
        workspaces: workspaces.map(serializeWorkspace).map(({ schemaVersion: _v, ...workspace }) => ({
          schemaVersion: _v,
          ...workspace,
        })),
      };
    },
  );

  routes.post(
    "/v1/workspaces",
    {
      schema: {
        tags: ["workspaces"],
        summary: "Create a workspace and assign the creator as its owner",
        body: CreateWorkspaceInputSchema,
        response: {
          201: WorkspaceResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const workspace = await options.service.createWorkspace(actor.actorId, request.body);
      return reply.code(201).send({
        schemaVersion: CONTRACT_VERSION,
        workspace: serializeWorkspace(workspace),
      });
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId",
    {
      schema: {
        tags: ["workspaces"],
        summary: "Get a workspace after membership verification",
        params: WorkspaceParamsSchema,
        response: {
          200: WorkspaceResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const workspace = await options.service.getWorkspace(
        actor.actorId,
        request.params.workspaceId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        workspace: serializeWorkspace(workspace),
      };
    },
  );

  routes.post(
    "/v1/workspaces/:workspaceId/projects",
    {
      schema: {
        tags: ["projects"],
        summary: "Create a project inside an authorized workspace",
        params: WorkspaceParamsSchema,
        body: CreateProjectInputSchema,
        response: {
          201: ProjectResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const project = await options.service.createProject(
        actor.actorId,
        request.params.workspaceId,
        request.body,
      );
      return reply.code(201).send({
        schemaVersion: CONTRACT_VERSION,
        project: serializeProject(project),
      });
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects",
    {
      schema: {
        tags: ["projects"],
        summary: "List projects within an authorized workspace",
        params: WorkspaceParamsSchema,
        response: {
          200: ProjectListResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const projects = await options.service.listProjects(
        actor.actorId,
        request.params.workspaceId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        projects: projects.map(serializeProject),
      };
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects/:projectId",
    {
      schema: {
        tags: ["projects"],
        summary: "Get a project scoped to its workspace",
        params: ProjectParamsSchema,
        response: {
          200: ProjectResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const project = await options.service.getProject(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        project: serializeProject(project),
      };
    },
  );

  routes.patch(
    "/v1/workspaces/:workspaceId/projects/:projectId",
    {
      schema: {
        tags: ["projects"],
        summary: "Update a project with owner/admin authorization",
        params: ProjectParamsSchema,
        body: UpdateProjectInputSchema,
        response: {
          200: ProjectResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const project = await options.service.updateProject(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.body,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        project: serializeProject(project),
      };
    },
  );

  routes.post(
    "/v1/workspaces/:workspaceId/projects/:projectId/repositories",
    {
      schema: {
        tags: ["repositories"],
        summary: "Link credential-free GitHub repository metadata",
        params: ProjectParamsSchema,
        body: LinkProjectRepositoryInputSchema,
        response: {
          201: RepositoryResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const repository = await options.service.linkRepository(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
        request.body,
      );
      return reply.code(201).send({
        schemaVersion: CONTRACT_VERSION,
        repository: serializeRepository(repository),
      });
    },
  );

  routes.get(
    "/v1/workspaces/:workspaceId/projects/:projectId/repositories",
    {
      schema: {
        tags: ["repositories"],
        summary: "List linked repositories for a workspace project",
        params: ProjectParamsSchema,
        response: {
          200: RepositoryListResponseSchema,
          401: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await actorFor(request, reply);
      if (!actor) return;
      const repositories = await options.service.listRepositories(
        actor.actorId,
        request.params.workspaceId,
        request.params.projectId,
      );
      return {
        schemaVersion: CONTRACT_VERSION,
        repositories: repositories.map(serializeRepository),
      };
    },
  );
}
