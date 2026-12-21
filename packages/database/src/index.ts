import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { loadDatabaseConfig } from "./config.js";
import { schema } from "./schema/index.js";

export type AppDatabase = NodePgDatabase<typeof schema>;
export type DatabaseTransaction = Parameters<
  Parameters<AppDatabase["transaction"]>[0]
>[0];

export interface DatabaseConnection {
  db: AppDatabase;
  pool: Pool;
}

export interface CreateDatabaseOptions {
  connectionString?: string;
  poolMax?: number;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  onPoolError?: (error: Error) => void;
}

export function createDatabase(
  options: CreateDatabaseOptions = {},
): DatabaseConnection {
  const config = loadDatabaseConfig(
    options.connectionString
      ? {
          DATABASE_URL: options.connectionString,
          DATABASE_POOL_MAX: String(options.poolMax ?? 10),
        }
      : process.env,
  );

  const pool = new Pool({
    connectionString: config.connectionString,
    max: options.poolMax ?? config.poolMax,
    connectionTimeoutMillis:
      options.connectionTimeoutMillis ?? config.connectionTimeoutMillis,
    idleTimeoutMillis: options.idleTimeoutMillis ?? config.idleTimeoutMillis,
    allowExitOnIdle: false,
  });

  pool.on("error", (error: Error) => {
    options.onPoolError?.(error);
  });

  return {
    db: drizzle(pool, { schema }),
    pool,
  };
}

export async function closeDatabase(
  connection: DatabaseConnection,
): Promise<void> {
  await connection.pool.end();
}

export async function checkDatabaseConnection(
  connection: DatabaseConnection,
): Promise<void> {
  await connection.pool.query("select 1");
}

export function withTransaction<TResult>(
  db: AppDatabase,
  operation: (transaction: DatabaseTransaction) => Promise<TResult>,
): Promise<TResult> {
  return db.transaction(async (transaction) => operation(transaction));
}

export { loadDatabaseConfig } from "./config.js";
export {
  peiSchema,
  platformMetadata,
  projectEvents,
  outboxMessages,
  processedMessages,
  projectRepositories,
  conversations,
  conversationMessages,
  projects,
  schema,
  workspaceMemberships,
  workspaces,
} from "./schema/index.js";
export {
  getMigrationStatus,
  migrateDatabase,
  type DatabaseMigrationStatus,
  type MigrationEntryStatus,
} from "./migrations.js";

export { createWorkspaceProjectStore } from "./workspace-project-store.js";
export { createConversationStore } from "./conversation-store.js";
export { createOutboxRelayStore, processMessageOnce } from "./outbox-store.js";
