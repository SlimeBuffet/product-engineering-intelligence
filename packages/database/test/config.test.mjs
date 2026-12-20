import assert from "node:assert/strict";
import test from "node:test";

import { loadDatabaseConfig } from "../dist/config.js";

test("loads a valid PostgreSQL URL and bounded pool size", () => {
  const config = loadDatabaseConfig({
    DATABASE_URL: "postgresql://pei:secret@127.0.0.1:5432/pei",
    DATABASE_POOL_MAX: "7",
  });

  assert.equal(
    config.connectionString,
    "postgresql://pei:secret@127.0.0.1:5432/pei",
  );
  assert.equal(config.poolMax, 7);
  assert.equal(config.connectionTimeoutMillis, 5000);
  assert.equal(config.idleTimeoutMillis, 30000);
});

test("rejects a missing or invalid PostgreSQL URL", () => {
  assert.throws(() => loadDatabaseConfig({}), /DATABASE_URL is required/);
  assert.throws(
    () => loadDatabaseConfig({ DATABASE_URL: "not-a-url" }),
    /valid PostgreSQL connection URL/,
  );
  assert.throws(
    () => loadDatabaseConfig({ DATABASE_URL: "https://example.com" }),
    /postgres or postgresql protocol/,
  );
});

test("rejects unreasonable pool sizes", () => {
  const connection = "postgresql://pei:local@127.0.0.1:5432/pei";
  assert.throws(
    () =>
      loadDatabaseConfig({
        DATABASE_URL: connection,
        DATABASE_POOL_MAX: "0",
      }),
    /DATABASE_POOL_MAX must be an integer/,
  );
  assert.throws(
    () =>
      loadDatabaseConfig({
        DATABASE_URL: connection,
        DATABASE_POOL_MAX: "101",
      }),
    /DATABASE_POOL_MAX must be an integer/,
  );
});
