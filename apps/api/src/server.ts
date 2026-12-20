import type { FastifyInstance } from "fastify";
import { pathToFileURL } from "node:url";

import { createAuthAdapterFromEnvironment } from "@pei/auth";
import { buildApp } from "./app.js";
import {
  checkDatabaseConnection,
  closeDatabase,
  createDatabase,
  createWorkspaceProjectStore,
} from "@pei/database";
import { WorkspaceProjectService } from "@pei/domain";
import { loadConfig } from "./config.js";

export interface ShutdownSignalSource {
  on(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  off(event: "SIGINT" | "SIGTERM", listener: () => void): unknown;
  exitCode?: number | string | null | undefined;
}

export function registerShutdownHandlers(
  app: FastifyInstance,
  processSource: ShutdownSignalSource = process,
): () => void {
  let closing = false;

  const shutdown = (signal: "SIGINT" | "SIGTERM") => {
    if (closing) return;
    closing = true;

    app.log.info({ signal }, "Graceful API shutdown requested");
    void app.close().catch((error: unknown) => {
      processSource.exitCode = 1;
      app.log.error({ err: error, signal }, "Graceful API shutdown failed");
    });
  };

  const onInterrupt = () => shutdown("SIGINT");
  const onTerminate = () => shutdown("SIGTERM");

  processSource.on("SIGINT", onInterrupt);
  processSource.on("SIGTERM", onTerminate);

  return () => {
    processSource.off("SIGINT", onInterrupt);
    processSource.off("SIGTERM", onTerminate);
  };
}

export async function startServer(): Promise<void> {
  const config = loadConfig();
  const authAdapter = createAuthAdapterFromEnvironment({
    ...process.env,
    NODE_ENV: config.environment,
  });
  const database = createDatabase();
  const workspaceProjectService = new WorkspaceProjectService(
    createWorkspaceProjectStore(database.db),
  );
  const app = buildApp({
    environment: config.environment,
    workspaceProjectService,
    ...(authAdapter ? { authAdapter } : {}),
    readinessChecks: [
      {
        name: "database",
        check: () => checkDatabaseConnection(database),
      },
    ],
  });
  app.addHook("onClose", async () => closeDatabase(database));
  const removeShutdownHandlers = registerShutdownHandlers(app);

  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    removeShutdownHandlers();
    app.log.error({ err: error }, "Unable to start API server");
    await app.close();
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await startServer();
}
