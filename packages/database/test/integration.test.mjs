import assert from "node:assert/strict";
import test from "node:test";

import {
  checkDatabaseConnection,
  closeDatabase,
  createDatabase,
  getMigrationStatus,
  migrateDatabase,
  platformMetadata,
  withTransaction,
} from "../dist/index.js";
import { createIsolatedTestDatabase } from "../dist/testing.js";

async function createHarness(t) {
  const isolated = await createIsolatedTestDatabase();
  const connection = createDatabase({
    connectionString: isolated.connectionString,
    poolMax: 2,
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

  return { isolated, connection };
}

test("a clean database reports pending migrations then reaches the current schema", async (t) => {
  const { connection } = await createHarness(t);

  const before = await getMigrationStatus(connection.pool);
  assert.equal(before.appliedCount, 0);
  assert.equal(before.pendingCount, 1);
  assert.equal(before.isCurrent, false);

  await migrateDatabase(connection.db);
  const after = await getMigrationStatus(connection.pool);

  assert.equal(after.appliedCount, 1);
  assert.equal(after.pendingCount, 0);
  assert.equal(after.driftedCount, 0);
  assert.equal(after.unknownAppliedCount, 0);
  assert.equal(after.isCurrent, true);

  await checkDatabaseConnection(connection);
  const result = await connection.db
    .insert(platformMetadata)
    .values({
      key: "integration-test",
      value: { connected: true },
    })
    .returning({ key: platformMetadata.key });

  assert.deepEqual(result, [{ key: "integration-test" }]);
});

test("transaction helper commits successful work and rolls back failed work", async (t) => {
  const { connection } = await createHarness(t);
  await migrateDatabase(connection.db);

  await withTransaction(connection.db, async (transaction) => {
    await transaction.insert(platformMetadata).values({
      key: "committed",
      value: { state: "committed" },
    });
  });

  await assert.rejects(
    withTransaction(connection.db, async (transaction) => {
      await transaction.insert(platformMetadata).values({
        key: "rolled-back",
        value: { state: "must-not-persist" },
      });
      throw new Error("force rollback");
    }),
    /force rollback/,
  );

  const rows = await connection.db
    .select({ key: platformMetadata.key })
    .from(platformMetadata);

  assert.deepEqual(rows, [{ key: "committed" }]);
});

test("isolated test databases are uniquely named and safely destroyed", async (t) => {
  const first = await createIsolatedTestDatabase();
  const second = await createIsolatedTestDatabase();

  t.after(async () => {
    await first.destroy();
    await second.destroy();
  });

  assert.notEqual(first.databaseName, second.databaseName);
  assert.match(first.databaseName, /^pei_test_[a-f0-9]{32}$/);
  assert.match(second.databaseName, /^pei_test_[a-f0-9]{32}$/);

  await first.destroy();
  await first.destroy();
});
