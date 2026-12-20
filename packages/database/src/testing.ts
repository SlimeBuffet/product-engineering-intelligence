import { randomUUID } from "node:crypto";
import { Client } from "pg";

export interface IsolatedTestDatabase {
  databaseName: string;
  connectionString: string;
  destroy: () => Promise<void>;
}

export async function createIsolatedTestDatabase(
  adminConnectionString = process.env["TEST_DATABASE_ADMIN_URL"],
): Promise<IsolatedTestDatabase> {
  if (!adminConnectionString) {
    throw new Error(
      "TEST_DATABASE_ADMIN_URL is required for integration tests.",
    );
  }

  let adminUrl: URL;
  try {
    adminUrl = new URL(adminConnectionString);
  } catch {
    throw new Error("TEST_DATABASE_ADMIN_URL must be a valid PostgreSQL URL.");
  }

  if (
    adminUrl.protocol !== "postgres:" &&
    adminUrl.protocol !== "postgresql:"
  ) {
    throw new Error(
      "TEST_DATABASE_ADMIN_URL must use the PostgreSQL protocol.",
    );
  }

  const databaseName = `pei_test_${randomUUID().replaceAll("-", "")}`;
  const adminClient = new Client({
    connectionString: adminConnectionString,
  });

  await adminClient.connect();

  try {
    await adminClient.query(`CREATE DATABASE "${databaseName}"`);
  } catch (error) {
    await adminClient.end();
    throw error;
  }

  adminUrl.pathname = `/${databaseName}`;

  let destroyed = false;
  return {
    databaseName,
    connectionString: adminUrl.toString(),
    destroy: async () => {
      if (destroyed) return;
      destroyed = true;

      try {
        await adminClient.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()",
          [databaseName],
        );
        await adminClient.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
      } finally {
        await adminClient.end();
      }
    },
  };
}
