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
  const events = new Map();
  const outbox = new Map();

  const key = (workspaceId, actorId) => `${workspaceId}:${actorId}`;
  const transaction = async (operation) => {
    const snapshot = {
      workspaces: new Map(workspaces),
      memberships: new Map(memberships),
      projects: new Map(projects),
      repositories: new Map(repositories),
      events: new Map(events),
      outbox: new Map(outbox),
    };

    const tx = {
      appendProjectEvent: async (event) => {
        events.set(event.eventId, event);
      },
      enqueueOutboxMessage: async (message) => {
        outbox.set(message.messageId, message);
      },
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
      events.clear();
      outbox.clear();
      for (const [id, value] of snapshot.events) events.set(id, value);
      for (const [id, value] of snapshot.outbox) outbox.set(id, value);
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
    events,
    outbox,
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


test("project mutations append reference-only events and matching outbox envelopes", async () => {
  const { memory, service } = createService();
  const workspace = await service.createWorkspace("owner_1", {
    name: "Event Workspace",
    slug: "event-workspace",
  });
  const project = await service.createProject("owner_1", workspace.id, {
    name: "Event Project",
    slug: "event-project",
    description: "Initial description",
  });
  await service.updateProject("owner_1", workspace.id, project.id, {
    name: "Renamed Project",
  });
  const repository = await service.linkRepository(
    "owner_1",
    workspace.id,
    project.id,
    { repositoryUrl: "https://github.com/example/repo" },
  );

  const events = [...memory.events.values()];
  const messages = [...memory.outbox.values()];
  assert.deepEqual(
    events.map((event) => event.eventType),
    ["project.created", "project.updated", "project.repository_linked"],
  );
  assert.equal(messages.length, events.length);

  for (const [index, event] of events.entries()) {
    assert.equal(event.schemaVersion, "v1");
    assert.equal(event.workspace.workspaceId, workspace.id);
    assert.equal(event.project.workspaceId, workspace.id);
    assert.equal(event.project.projectId, project.id);
    assert.equal(event.aggregateType, "project");
    assert.equal(event.aggregateId, project.id);
    assert.equal(messages[index].event.eventId, event.eventId);
    assert.equal(messages[index].attempt, 0);
  }

  assert.deepEqual(events[0].payload, {
    workspaceId: workspace.id,
    projectId: project.id,
  });
  assert.deepEqual(events[1].payload, {
    workspaceId: workspace.id,
    projectId: project.id,
    changedFields: ["name"],
  });
  assert.deepEqual(events[2].payload, {
    workspaceId: workspace.id,
    projectId: project.id,
    repositoryId: repository.id,
  });

  for (const event of events) {
    assert.equal("name" in event.payload, false);
    assert.equal("repositoryUrl" in event.payload, false);
  }
});

test("project creation rolls back when the outbox append fails", async () => {
  const memory = createMemoryStore();
  const store = {
    listWorkspacesForActor: memory.store.listWorkspacesForActor,
    transaction: (operation) =>
      memory.store.transaction((transaction) =>
        operation({
          ...transaction,
          enqueueOutboxMessage: async () => {
            throw new Error("simulated outbox insert failure");
          },
        }),
      ),
  };
  const service = new WorkspaceProjectService(store, {
    now: () => new Date("2026-12-20T05:00:00.000Z"),
    createId: (prefix) => `${prefix}_rollback`,
  });
  const workspace = await service.createWorkspace("owner_1", {
    name: "Rollback Workspace",
    slug: "rollback-workspace",
  });

  await assert.rejects(
    service.createProject("owner_1", workspace.id, {
      name: "Must Roll Back",
      slug: "must-roll-back",
    }),
    /simulated outbox insert failure/,
  );
  assert.equal(memory.projects.size, 0);
  assert.equal(memory.events.size, 0);
  assert.equal(memory.outbox.size, 0);
});
