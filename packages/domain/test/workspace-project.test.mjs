import assert from "node:assert/strict";
import test from "node:test";

import {
  WorkspaceProjectError,
  WorkspaceProjectService,
} from "../dist/index.js";

function createMemoryStore() {
  const workspaces = new Map();
  const memberships = new Map();
  const projects = new Map();
  const repositories = new Map();

  const key = (workspaceId, actorId) => `${workspaceId}:${actorId}`;
  const transaction = async (operation) => {
    const snapshot = {
      workspaces: new Map(workspaces),
      memberships: new Map(memberships),
      projects: new Map(projects),
      repositories: new Map(repositories),
    };

    const tx = {
      insertWorkspace: async (input) => {
        const value = { ...input };
        workspaces.set(value.id, value);
        return value;
      },
      insertMembership: async (input) => {
        const value = { ...input };
        memberships.set(key(value.workspaceId, value.actorId), value);
        return value;
      },
      findMembership: async (workspaceId, actorId) =>
        memberships.get(key(workspaceId, actorId)) ?? null,
      findWorkspace: async (workspaceId) => workspaces.get(workspaceId) ?? null,
      insertProject: async (input) => {
        const value = { ...input };
        projects.set(`${value.workspaceId}:${value.id}`, value);
        return value;
      },
      listProjects: async (workspaceId) =>
        [...projects.values()].filter(
          (value) => value.workspaceId === workspaceId,
        ),
      findProject: async (workspaceId, projectId) =>
        projects.get(`${workspaceId}:${projectId}`) ?? null,
      updateProject: async (workspaceId, projectId, input) => {
        const id = `${workspaceId}:${projectId}`;
        const current = projects.get(id);
        if (!current) return null;
        const value = { ...current, ...input };
        projects.set(id, value);
        return value;
      },
      insertRepository: async (input) => {
        const value = { ...input };
        repositories.set(value.id, value);
        return value;
      },
      listRepositories: async (workspaceId, projectId) =>
        [...repositories.values()].filter(
          (value) =>
            value.workspaceId === workspaceId && value.projectId === projectId,
        ),
    };

    try {
      return await operation(tx);
    } catch (error) {
      workspaces.clear();
      memberships.clear();
      projects.clear();
      repositories.clear();
      for (const [id, value] of snapshot.workspaces) workspaces.set(id, value);
      for (const [id, value] of snapshot.memberships)
        memberships.set(id, value);
      for (const [id, value] of snapshot.projects) projects.set(id, value);
      for (const [id, value] of snapshot.repositories)
        repositories.set(id, value);
      throw error;
    }
  };

  return {
    store: {
      transaction,
      listWorkspacesForActor: async (actorId) => {
        const actorWorkspaceIds = new Set(
          [...memberships.values()]
            .filter((membership) => membership.actorId === actorId)
            .map((membership) => membership.workspaceId),
        );
        return [...workspaces.values()].filter((workspace) =>
          actorWorkspaceIds.has(workspace.id),
        );
      },
    },
    workspaces,
    memberships,
    projects,
    repositories,
  };
}

function createService() {
  const memory = createMemoryStore();
  let sequence = 0;
  const service = new WorkspaceProjectService(memory.store, {
    now: () => new Date("2026-12-20T05:00:00.000Z"),
    createId: (prefix) => `${prefix}_${++sequence}`,
  });
  return { memory, service };
}

test("workspace creation atomically creates an owner membership", async () => {
  const { memory, service } = createService();
  const workspace = await service.createWorkspace("actor_1", {
    name: "Team One",
    slug: "team-one",
  });

  assert.equal(workspace.id, "ws_1");
  assert.equal(memory.memberships.get("ws_1:actor_1").role, "owner");
  assert.deepEqual(
    (await service.listWorkspaces("actor_1")).map((item) => item.id),
    ["ws_1"],
  );
  assert.deepEqual(await service.listWorkspaces("actor_2"), []);
});

test("a workspace ID alone cannot authorize cross-workspace reads or writes", async () => {
  const { service } = createService();
  const first = await service.createWorkspace("actor_1", {
    name: "Team One",
    slug: "team-one",
  });
  const second = await service.createWorkspace("actor_2", {
    name: "Team Two",
    slug: "team-two",
  });
  const project = await service.createProject("actor_1", first.id, {
    name: "Project One",
    slug: "project-one",
  });

  await assert.rejects(
    service.getWorkspace("actor_2", first.id),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  await assert.rejects(
    service.getProject("actor_2", first.id, project.id),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  await assert.rejects(
    service.createProject("actor_2", first.id, {
      name: "Intrusion",
      slug: "intrusion",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  assert.equal((await service.listProjects("actor_2", second.id)).length, 0);
});

test("only workspace owners and admins can update projects or link repositories", async () => {
  const { memory, service } = createService();
  const workspace = await service.createWorkspace("owner_1", {
    name: "Team One",
    slug: "team-one",
  });
  await memory.store.transaction((tx) =>
    tx.insertMembership({
      id: "mem_member",
      workspaceId: workspace.id,
      actorId: "member_1",
      role: "member",
      createdAt: new Date("2026-12-20T05:00:00.000Z"),
    }),
  );
  const project = await service.createProject("member_1", workspace.id, {
    name: "Project One",
    slug: "project-one",
  });

  await assert.rejects(
    service.updateProject("member_1", workspace.id, project.id, {
      name: "Changed",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 403,
  );
  await assert.rejects(
    service.linkRepository("member_1", workspace.id, project.id, {
      repositoryUrl: "https://github.com/example/repo",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 403,
  );

  const updated = await service.updateProject(
    "owner_1",
    workspace.id,
    project.id,
    {
      name: "Updated Project",
    },
  );
  assert.equal(updated.name, "Updated Project");
});

test("repository metadata rejects non-GitHub URLs and embedded credentials", async () => {
  const { service } = createService();
  const workspace = await service.createWorkspace("owner_1", {
    name: "Team One",
    slug: "team-one",
  });
  const project = await service.createProject("owner_1", workspace.id, {
    name: "Project One",
    slug: "project-one",
  });

  await assert.rejects(
    service.linkRepository("owner_1", workspace.id, project.id, {
      repositoryUrl: "https://token@github.com/example/repo",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 409,
  );
  await assert.rejects(
    service.linkRepository("owner_1", workspace.id, project.id, {
      repositoryUrl: "http://github.com/example/repo",
    }),
    WorkspaceProjectError,
  );
});
