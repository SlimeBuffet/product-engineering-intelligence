import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceProjectError, WorkspaceProjectService } from "@pei/domain";
import {
  closeDatabase,
  createDatabase,
  migrateDatabase,
  projectRepositories,
  workspaceMemberships,
} from "../dist/index.js";
import { createIsolatedTestDatabase } from "../dist/testing.js";
import { createWorkspaceProjectStore } from "../dist/workspace-project-store.js";

async function createHarness(t) {
  const isolated = await createIsolatedTestDatabase();
  const connection = createDatabase({
    connectionString: isolated.connectionString,
    poolMax: 3,
  });

  try {
    await migrateDatabase(connection.db);
  } catch (error) {
    await closeDatabase(connection);
    await isolated.destroy();
    throw error;
  }

  t.after(async () => {
    await closeDatabase(connection);
    await isolated.destroy();
  });

  const service = new WorkspaceProjectService(
    createWorkspaceProjectStore(connection.db),
  );
  return { connection, service };
}

test("workspace creation and owner membership are atomic and actor-scoped", async (t) => {
  const { service } = await createHarness(t);
  const workspace = await service.createWorkspace("actor_one", {
    name: "Workspace One",
    slug: "workspace-one",
  });

  assert.match(workspace.id, /^ws_[a-f0-9-]{36}$/);
  assert.equal(workspace.status, "active");
  assert.deepEqual(
    (await service.listWorkspaces("actor_one")).map((item) => item.id),
    [workspace.id],
  );
  assert.deepEqual(await service.listWorkspaces("actor_two"), []);
});

test("workspace membership is required even when the caller knows the workspace ID", async (t) => {
  const { service } = await createHarness(t);
  const workspace = await service.createWorkspace("actor_one", {
    name: "Workspace One",
    slug: "workspace-one",
  });

  await assert.rejects(
    service.getWorkspace("actor_two", workspace.id),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  await assert.rejects(
    service.createProject("actor_two", workspace.id, {
      name: "Unauthorized",
      slug: "unauthorized",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
});

test("project queries and writes always include workspace scope", async (t) => {
  const { service } = await createHarness(t);
  const firstWorkspace = await service.createWorkspace("actor_one", {
    name: "Workspace One",
    slug: "workspace-one",
  });
  const secondWorkspace = await service.createWorkspace("actor_two", {
    name: "Workspace Two",
    slug: "workspace-two",
  });
  const project = await service.createProject("actor_one", firstWorkspace.id, {
    name: "Project One",
    slug: "project-one",
  });

  await assert.rejects(
    service.getProject("actor_two", firstWorkspace.id, project.id),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  await assert.rejects(
    service.updateProject("actor_two", secondWorkspace.id, project.id, {
      name: "Cross tenant overwrite",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 404,
  );
  assert.deepEqual(
    await service.listProjects("actor_two", secondWorkspace.id),
    [],
  );
  assert.equal(
    (await service.getProject("actor_one", firstWorkspace.id, project.id)).name,
    "Project One",
  );
});

test("workspace-project composite foreign key rejects cross-workspace repository links", async (t) => {
  const { connection, service } = await createHarness(t);
  const firstWorkspace = await service.createWorkspace("actor_one", {
    name: "Workspace One",
    slug: "workspace-one",
  });
  const secondWorkspace = await service.createWorkspace("actor_two", {
    name: "Workspace Two",
    slug: "workspace-two",
  });
  const project = await service.createProject("actor_one", firstWorkspace.id, {
    name: "Project One",
    slug: "project-one",
  });

  await assert.rejects(
    connection.db.insert(projectRepositories).values({
      id: "rpl_cross_workspace",
      workspaceId: secondWorkspace.id,
      projectId: project.id,
      provider: "github",
      repositoryUrl: "https://github.com/example/repo",
    }),
  );
});

test("members can read and create projects but only admins can update or link repositories", async (t) => {
  const { connection, service } = await createHarness(t);
  const workspace = await service.createWorkspace("owner_one", {
    name: "Workspace One",
    slug: "workspace-one",
  });

  await connection.db.insert(workspaceMemberships).values({
    id: "mem_member",
    workspaceId: workspace.id,
    actorId: "member_one",
    role: "member",
  });

  const project = await service.createProject("member_one", workspace.id, {
    name: "Member Project",
    slug: "member-project",
  });

  await assert.rejects(
    service.updateProject("member_one", workspace.id, project.id, {
      name: "Denied",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 403,
  );
  await assert.rejects(
    service.linkRepository("member_one", workspace.id, project.id, {
      repositoryUrl: "https://github.com/example/repo",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 403,
  );

  const link = await service.linkRepository(
    "owner_one",
    workspace.id,
    project.id,
    {
      repositoryUrl: "https://github.com/example/repo.git",
      defaultBranch: "main",
    },
  );
  assert.equal(link.repositoryUrl, "https://github.com/example/repo");
  assert.equal(link.defaultBranch, "main");
});
