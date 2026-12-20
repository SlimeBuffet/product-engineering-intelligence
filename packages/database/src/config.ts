export interface DatabaseConfig {
  connectionString: string;
  poolMax: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
}

export function loadDatabaseConfig(
  environment: NodeJS.ProcessEnv = process.env,
): DatabaseConfig {
  const connectionString = environment["DATABASE_URL"]?.trim();

  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(connectionString);
  } catch {
    throw new Error(
      "DATABASE_URL must be a valid PostgreSQL connection URL.",
    );
  }

  if (
    parsedUrl.protocol !== "postgres:" &&
    parsedUrl.protocol !== "postgresql:"
  ) {
    throw new Error(
      "DATABASE_URL must use the postgres or postgresql protocol.",
    );
  }

  const poolMax = Number(environment["DATABASE_POOL_MAX"] ?? "10");
  if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 100) {
    throw new Error(
      "DATABASE_POOL_MAX must be an integer between 1 and 100.",
    );
  }

  return {
    connectionString,
    poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  };
}
