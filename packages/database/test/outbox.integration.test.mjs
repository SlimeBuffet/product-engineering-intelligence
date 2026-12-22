import assert from "node:assert/strict";
import test from "node:test";

import {
  closeDatabase,
  createDatabase,
  createOutboxRelayStore,
  migrateDatabase,
  processMessageOnce,
} from "../dist/index.js";
import { createIsolatedTestDatabase } from "../dist/testing.js";
import { WorkspaceProjectError, WorkspaceProjectService } from "@pei/domain";
import { createWorkspaceProjectStore } from "../dist/workspace-project-store.js";

async function createHarness(t) {
  const isolated = await createIsolatedTestDatabase();
  const connection = createDatabase({
    connectionString: isolated.connectionString,
    poolMax: 4,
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

async function createProjectWithEvent(service) {
  const workspace = await service.createWorkspace("event_owner", {
    name: "Event Workspace",
    slug: "event-workspace",
  });
  const project = await service.createProject("event_owner", workspace.id, {
    name: "Event Project",
    slug: "event-project",
  });
  return { workspace, project };
}

test("duplicate workspace, project, and repository keys map to safe conflicts", async (t) => {
  const { connection, service } = await createHarness(t);
  const workspace = await service.createWorkspace("event_owner", {
    name: "Unique Workspace",
    slug: "unique-workspace",
  });

  await assert.rejects(
    service.createWorkspace("another_owner", {
      name: "Duplicate Workspace",
      slug: "unique-workspace",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 409,
  );

  const project = await service.createProject("event_owner", workspace.id, {
    name: "Unique Project",
    slug: "unique-project",
  });

  await assert.rejects(
    service.createProject("event_owner", workspace.id, {
      name: "Duplicate Project",
      slug: "unique-project",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 409,
  );

  await service.linkRepository("event_owner", workspace.id, project.id, {
    repositoryUrl: "https://github.com/example/unique-repository",
  });

  await assert.rejects(
    service.linkRepository("event_owner", workspace.id, project.id, {
      repositoryUrl: "https://github.com/example/unique-repository",
    }),
    (error) =>
      error instanceof WorkspaceProjectError && error.statusCode === 409,
  );

  const counts = await connection.pool.query(
    `select
       (select count(*)::int from pei.workspaces where slug = $1) as workspaces,
       (select count(*)::int from pei.projects where workspace_id = $2) as projects,
       (select count(*)::int from pei.project_repositories where workspace_id = $2) as repositories,
       (select count(*)::int from pei.project_events where workspace_id = $2) as events`,
    ["unique-workspace", workspace.id],
  );
  assert.deepEqual(counts.rows[0], {
    workspaces: 1,
    projects: 1,
    repositories: 1,
    events: 2,
  });
});

test("project changes write append-only event records and matching outbox envelopes in the same transaction", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace, project } = await createProjectWithEvent(service);

  await service.updateProject("event_owner", workspace.id, project.id, {
    name: "Renamed Project",
  });
  await service.linkRepository("event_owner", workspace.id, project.id, {
    repositoryUrl: "https://github.com/example/project",
    defaultBranch: "main",
  });

  const events = await connection.pool.query(
    `select id, event_type, payload, occurred_at
     from pei.project_events
     where workspace_id = $1 and project_id = $2
     order by occurred_at asc`,
    [workspace.id, project.id],
  );
  assert.deepEqual(
    events.rows.map((row) => row.event_type),
    ["project.created", "project.updated", "project.repository_linked"],
  );
  assert.deepEqual(events.rows[0].payload, {
    workspaceId: workspace.id,
    projectId: project.id,
  });
  assert.deepEqual(events.rows[1].payload, {
    workspaceId: workspace.id,
    projectId: project.id,
    changedFields: ["name"],
  });
  assert.equal("name" in events.rows[0].payload, false);
  assert.equal("repositoryUrl" in events.rows[2].payload, false);

  const messages = await connection.pool.query(
    `select id, event_id, status, attempts, envelope
     from pei.outbox_messages
     where workspace_id = $1
     order by created_at asc`,
    [workspace.id],
  );
  assert.equal(messages.rowCount, events.rowCount);
  assert.deepEqual(
    messages.rows.map((row) => row.event_id).sort(),
    events.rows.map((row) => row.id).sort(),
  );
  assert.ok(messages.rows.every((row) => row.status === "pending"));
  assert.ok(messages.rows.every((row) => row.attempts === 0));
  assert.ok(
    messages.rows.every((row) => row.envelope.event.eventId === row.event_id),
  );
});

test("failed project mutation rolls back its project, event, and outbox atomically", async (t) => {
  const { connection, service } = await createHarness(t);
  const workspace = await service.createWorkspace("event_owner", {
    name: "Rollback Workspace",
    slug: "rollback-workspace",
  });
  const databaseStore = createWorkspaceProjectStore(connection.db);
  const failingStore = {
    ...databaseStore,
    transaction: (operation) =>
      databaseStore.transaction((transaction) =>
        operation({
          ...transaction,
          enqueueOutboxMessage: async (message) => {
            await transaction.enqueueOutboxMessage(message);
            throw new Error("simulated outbox enqueue failure");
          },
        }),
      ),
  };
  const failingService = new WorkspaceProjectService(failingStore);

  await assert.rejects(
    failingService.createProject("event_owner", workspace.id, {
      name: "Must Roll Back",
      slug: "must-roll-back",
    }),
    /simulated outbox enqueue failure/,
  );

  const counts = await connection.pool.query(
    `select
       (select count(*)::int from pei.projects where workspace_id = $1) as projects,
       (select count(*)::int from pei.project_events where workspace_id = $1) as events,
       (select count(*)::int from pei.outbox_messages where workspace_id = $1) as messages`,
    [workspace.id],
  );
  assert.deepEqual(counts.rows[0], { projects: 0, events: 0, messages: 0 });
});

test("project event rows reject update and delete attempts", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace, project } = await createProjectWithEvent(service);
  const event = await connection.pool.query(
    "select id from pei.project_events where workspace_id = $1 and project_id = $2 limit 1",
    [workspace.id, project.id],
  );
  const eventId = event.rows[0].id;

  await assert.rejects(
    connection.pool.query(
      "update pei.project_events set event_type = 'project.updated' where id = $1",
      [eventId],
    ),
    (error) => error.code === "55000",
  );
  await assert.rejects(
    connection.pool.query("delete from pei.project_events where id = $1", [
      eventId,
    ]),
    (error) => error.code === "55000",
  );

  const count = await connection.pool.query(
    "select count(*)::int as count from pei.project_events where id = $1",
    [eventId],
  );
  assert.equal(count.rows[0].count, 1);
});

test("project event rows reject truncate attempts, including cascades", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace, project } = await createProjectWithEvent(service);

  await assert.rejects(
    connection.pool.query("truncate table pei.project_events cascade"),
    (error) => error.code === "55000",
  );

  const counts = await connection.pool.query(
    `select
       (select count(*)::int from pei.project_events where workspace_id = $1 and project_id = $2) as events,
       (select count(*)::int from pei.outbox_messages where workspace_id = $1) as messages`,
    [workspace.id, project.id],
  );
  assert.deepEqual(counts.rows[0], { events: 1, messages: 1 });
});

test("outbox claim leases prevent concurrent workers from claiming the same message", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  const relayStore = createOutboxRelayStore(connection.pool);
  const now = new Date();
  const [first, second] = await Promise.all([
    relayStore.claimAvailableMessages({ now, limit: 1, leaseMs: 30_000 }),
    relayStore.claimAvailableMessages({ now, limit: 1, leaseMs: 30_000 }),
  ]);

  const claimedIds = [...first, ...second].map((item) => item.messageId);
  assert.equal(new Set(claimedIds).size, claimedIds.length);
  assert.ok(claimedIds.length >= 1);
  assert.ok(claimedIds.length <= 2);

  const pending = await connection.pool.query(
    "select count(*)::int as count from pei.outbox_messages where workspace_id = $1 and status = 'pending'",
    [workspace.id],
  );
  assert.equal(pending.rows[0].count, 1 - claimedIds.length);
});

test("expired leases can be reclaimed and stale workers cannot ack or retry", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  const store = createOutboxRelayStore(connection.pool);
  const leaseStartedAt = new Date();
  const originalClaim = await store.claimAvailableMessages({
    now: leaseStartedAt,
    limit: 1,
    leaseMs: 30_000,
  });

  assert.equal(originalClaim.length, 1);
  const original = originalClaim[0];

  const reclaimed = await store.claimAvailableMessages({
    now: new Date(leaseStartedAt.getTime() + 31_000),
    limit: 1,
    leaseMs: 30_000,
  });

  assert.equal(reclaimed.length, 1);
  const current = reclaimed[0];
  assert.equal(current.messageId, original.messageId);
  assert.notEqual(current.claimToken, original.claimToken);
  assert.equal(current.attempt, original.attempt + 1);

  assert.equal(
    await store.markPublished(
      original.messageId,
      original.claimToken,
      new Date(leaseStartedAt.getTime() + 32_000),
    ),
    false,
  );
  assert.equal(
    await store.scheduleRetry({
      messageId: original.messageId,
      claimToken: original.claimToken,
      availableAt: new Date(leaseStartedAt.getTime() + 33_000),
      deadLetter: false,
      errorCode: "STALE_WORKER",
    }),
    false,
  );

  assert.equal(
    await store.markPublished(
      current.messageId,
      current.claimToken,
      new Date(leaseStartedAt.getTime() + 34_000),
    ),
    true,
  );

  const stored = await connection.pool.query(
    "select status, attempts, last_error from pei.outbox_messages where id = $1",
    [current.messageId],
  );
  assert.deepEqual(stored.rows[0], {
    status: "published",
    attempts: 2,
    last_error: null,
  });
  assert.ok(workspace.id);
});

test("outbox messages can be acknowledged, retried, and dead-lettered only by the current claim", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  await service.updateProject(
    "event_owner",
    workspace.id,
    (
      await connection.pool.query(
        "select id from pei.projects where workspace_id = $1 limit 1",
        [workspace.id],
      )
    ).rows[0].id,
    { name: "Second Event Project" },
  );
  const store = createOutboxRelayStore(connection.pool);
  const firstClaim = await store.claimAvailableMessages({
    now: new Date(),
    limit: 1,
    leaseMs: 30_000,
  });
  assert.equal(firstClaim.length, 1);

  const lease = firstClaim[0];
  const published = await store.markPublished(
    lease.messageId,
    lease.claimToken,
    new Date(),
  );
  assert.equal(published, true);
  assert.equal(
    await store.markPublished(lease.messageId, lease.claimToken, new Date()),
    false,
  );

  const nextClaim = await store.claimAvailableMessages({
    now: new Date(Date.now() + 60_000),
    limit: 1,
    leaseMs: 30_000,
  });
  assert.equal(nextClaim.length, 1);
  const next = nextClaim[0];
  assert.equal(
    await store.scheduleRetry({
      messageId: next.messageId,
      claimToken: "stale-claim",
      availableAt: new Date(),
      deadLetter: false,
      errorCode: "NETWORK_ERROR",
    }),
    false,
  );
  assert.equal(
    await store.scheduleRetry({
      messageId: next.messageId,
      claimToken: next.claimToken,
      availableAt: new Date(),
      deadLetter: true,
      errorCode: "NETWORK_ERROR",
    }),
    true,
  );

  const dead = await connection.pool.query(
    "select status, last_error from pei.outbox_messages where id = $1",
    [next.messageId],
  );
  assert.equal(dead.rows[0].status, "dead");
  assert.equal(dead.rows[0].last_error, "NETWORK_ERROR");
  assert.ok(workspace.id);
});

test("consumer processing markers and database effects commit exactly once per consumer and message", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  const messageResult = await connection.pool.query(
    "select id from pei.outbox_messages where workspace_id = $1 limit 1",
    [workspace.id],
  );
  const messageId = messageResult.rows[0].id;
  let calls = 0;

  const first = await processMessageOnce(
    connection.pool,
    "project-search-index",
    messageId,
    async (client) => {
      calls += 1;
      await client.query(
        `insert into pei.platform_metadata (key, value)
         values ($1, $2::jsonb)
         on conflict (key) do update set value = excluded.value`,
        [`indexed:${messageId}`, JSON.stringify({ indexed: true })],
      );
      return "indexed";
    },
  );
  const duplicate = await processMessageOnce(
    connection.pool,
    "project-search-index",
    messageId,
    async () => {
      calls += 1;
      return "should-not-run";
    },
  );

  assert.deepEqual(first, { processed: true, result: "indexed" });
  assert.deepEqual(duplicate, { processed: false });
  assert.equal(calls, 1);

  const marker = await connection.pool.query(
    "select count(*)::int as count from pei.processed_messages where consumer_name = $1 and message_id = $2",
    ["project-search-index", messageId],
  );
  assert.equal(marker.rows[0].count, 1);
});

test("failed consumer transaction rolls back its processed marker and can be retried", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  const messageResult = await connection.pool.query(
    "select id from pei.outbox_messages where workspace_id = $1 limit 1",
    [workspace.id],
  );
  const messageId = messageResult.rows[0].id;

  await assert.rejects(
    processMessageOnce(
      connection.pool,
      "project-analytics",
      messageId,
      async (client) => {
        await client.query(
          "insert into pei.platform_metadata (key, value) values ($1, $2::jsonb)",
          [`analytics:${messageId}`, JSON.stringify({ processed: true })],
        );
        throw new Error("simulated consumer failure");
      },
    ),
    /simulated consumer failure/,
  );

  const retry = await processMessageOnce(
    connection.pool,
    "project-analytics",
    messageId,
    async (client) => {
      await client.query(
        "insert into pei.platform_metadata (key, value) values ($1, $2::jsonb)",
        [`analytics:${messageId}`, JSON.stringify({ processed: true })],
      );
      return "complete";
    },
  );

  assert.deepEqual(retry, { processed: true, result: "complete" });
});

test("outbox status rows must keep lease and publication metadata consistent", async (t) => {
  const { connection, service } = await createHarness(t);
  const { workspace } = await createProjectWithEvent(service);
  const message = await connection.pool.query(
    "select id from pei.outbox_messages where workspace_id = $1 limit 1",
    [workspace.id],
  );
  const messageId = message.rows[0].id;

  await assert.rejects(
    connection.pool.query(
      "update pei.outbox_messages set status = 'processing' where id = $1",
      [messageId],
    ),
    (error) => error.code === "23514",
  );

  await assert.rejects(
    connection.pool.query(
      "update pei.outbox_messages set status = 'published', published_at = now() where id = $1",
      [messageId],
    ),
    (error) => error.code === "23514",
  );

  const stored = await connection.pool.query(
    "select status, attempts, locked_at, lease_expires_at, claim_token, published_at from pei.outbox_messages where id = $1",
    [messageId],
  );
  assert.deepEqual(stored.rows[0], {
    status: "pending",
    attempts: 0,
    locked_at: null,
    lease_expires_at: null,
    claim_token: null,
    published_at: null,
  });
});
