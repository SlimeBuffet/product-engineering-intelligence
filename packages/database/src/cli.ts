import { createDatabase, closeDatabase, loadDatabaseConfig } from "./index.js";
import { pathToFileURL } from "node:url";
import {
  getMigrationStatus,
  migrateDatabase,
} from "./migrations.js";

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command !== "migrate" && command !== "status") {
    throw new Error("Usage: database-cli migrate|status");
  }

  const config = loadDatabaseConfig();
  const connection = createDatabase({
    connectionString: config.connectionString,
    poolMax: 1,
  });

  try {
    if (command === "migrate") {
      await migrateDatabase(connection.db);
    }

    const status = await getMigrationStatus(connection.pool);
    console.log(JSON.stringify(status, null, 2));

    if (!status.isCurrent) {
      process.exitCode = 1;
    }
  } finally {
    await closeDatabase(connection);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main().catch((error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown database command error.";
    console.error(message);
    process.exitCode = 1;
  });
}
