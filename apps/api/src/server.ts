import type { FastifyInstance } from "fastify";
import { createAuthAdapterFromEnvironment } from "@pei/auth";
import { pathToFileURL } from "node:url";

import {
  checkDatabaseConnection,
  closeDatabase,
  createDatabase,
  createConversationStore,
  createWorkspaceProjectStore,
} from "@pei/database";
import { ConversationService, WorkspaceProjectService } from "@pei/domain";
import { loadConfig } from "./config.js";
import {
  loadObservabilityConfig,
  startObservability,
} from "@pei/observability";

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
  const observability = await startObservability(loadObservabilityConfig());

  let database: ReturnType<typeof createDatabase> | undefined;
  let app: FastifyInstance | undefined;
  let removeShutdownHandlers: (() => void) | undefined;

  try {
    // Initialize OpenTelemetry HTTP client instrumentation before loading
    // the API application and its framework modules.
    const { buildApp } = await import("./app.js");
    database = createDatabase();
    const workspaceProjectService = new WorkspaceProjectService(
      createWorkspaceProjectStore(database.db),
    );
    const conversationService = new ConversationService(
      createConversationStore(database.db),
    );
    app = buildApp({
      environment: config.environment,
      metricsEnabled: config.metricsEnabled,
      workspaceProjectService,
      conversationService,
      ...(authAdapter ? { authAdapter } : {}),
      readinessChecks: [
        {
          name: "database",
          check: () => checkDatabaseConnection(database!),
        },
      ],
    });
    app.addHook("onClose", async () => {
      try {
        await closeDatabase(database!);
      } finally {
        await observability.shutdown();
      }
    });
    removeShutdownHandlers = registerShutdownHandlers(app);

    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    removeShutdownHandlers?.();

    if (app) {
      app.log.error({ err: error }, "Unable to start API server");
      await app.close();
    } else {
      if (database) await closeDatabase(database);
      await observability.shutdown();
    }

    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await startServer();
}
