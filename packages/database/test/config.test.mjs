import assert from "node:assert/strict";
import test from "node:test";

import { loadDatabaseConfig } from "../dist/config.js";

const validDatabaseUrl = "postgresql://localhost/pei";

test("loads a valid PostgreSQL URL and bounded pool size", () => {
  const config = loadDatabaseConfig({
    DATABASE_URL: validDatabaseUrl,
    DATABASE_POOL_MAX: "7",
  });

  assert.equal(config.connectionString, validDatabaseUrl);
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
  assert.throws(
    () =>
      loadDatabaseConfig({
        DATABASE_URL: validDatabaseUrl,
        DATABASE_POOL_MAX: "0",
      }),
    /DATABASE_POOL_MAX must be an integer/,
  );
  assert.throws(
    () =>
      loadDatabaseConfig({
        DATABASE_URL: validDatabaseUrl,
        DATABASE_POOL_MAX: "101",
      }),
    /DATABASE_POOL_MAX must be an integer/,
  );
});
