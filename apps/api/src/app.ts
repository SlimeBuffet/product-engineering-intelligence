import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

import swagger from "@fastify/swagger";
import type { AuthAdapter } from "@pei/auth";
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Type from "typebox";

import type { RuntimeEnvironment } from "./config.js";
import { registerConversationRoutes } from "./conversation-routes.js";
import {
  registerWorkspaceProjectRoutes,
  type ResolveActor,
} from "./workspace-routes.js";
import type { ConversationService, WorkspaceProjectService } from "@pei/domain";
import {
  createHttpMetrics,
  createServerRequestTrace,
  createStructuredLoggerOptions,
  type HttpMetrics,
  type ServerRequestTrace,
  type TraceCorrelation,
} from "@pei/observability";

export { LOGGER_REDACT_PATHS } from "@pei/observability";

export interface ReadinessCheck {
  name: string;
  check: () => Promise<void> | void;
}

export interface BuildAppOptions {
  environment?: RuntimeEnvironment;
  logger?: FastifyServerOptions["logger"];
  logLevel?: string;
  readinessChecks?: readonly ReadinessCheck[];
  workspaceProjectService?: WorkspaceProjectService;
  conversationService?: ConversationService;
  resolveActor?: ResolveActor;
  authAdapter?: AuthAdapter;
  metricsEnabled?: boolean;
  metrics?: HttpMetrics;
}

const LivenessResponseSchema = Type.Object(
  {
    status: Type.Literal("live"),
    requestId: Type.String({ minLength: 1 }),
    uptimeSeconds: Type.Number({ minimum: 0 }),
  },
  { additionalProperties: false },
);

const ReadinessStateSchema = Type.Union([
  Type.Literal("ready"),
  Type.Literal("unavailable"),
]);

const ReadinessResponseSchema = Type.Object(
  {
    status: Type.Union([Type.Literal("ready"), Type.Literal("not_ready")]),
    requestId: Type.String({ minLength: 1 }),
    checks: Type.Record(Type.String(), ReadinessStateSchema),
  },
  { additionalProperties: false },
);

type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

function errorCodeFor(statusCode: number): ApiErrorCode {
  switch (statusCode) {
    case 400:
      return "VALIDATION_ERROR";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return statusCode >= 400 && statusCode < 500
        ? "VALIDATION_ERROR"
        : "INTERNAL_ERROR";
  }
}

function safeErrorMessage(statusCode: number): string {
  switch (statusCode) {
    case 400:
      return "Request validation failed.";
    case 401:
      return "Authentication is required.";
    case 403:
      return "The operation is not permitted.";
    case 404:
      return "The requested resource was not found.";
    case 409:
      return "The request conflicts with the current resource state.";
    case 429:
      return "Too many requests.";
    case 503:
      return "The service is temporarily unavailable.";
    default:
      return statusCode >= 400 && statusCode < 500
        ? "The request could not be processed."
        : "An unexpected server error occurred.";
  }
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const environment = options.environment ?? "development";
  const readinessChecks = options.readinessChecks ?? [];
  const readinessNames = new Set<string>();

  for (const readinessCheck of readinessChecks) {
    const name = readinessCheck.name.trim();
    if (!name) {
      throw new Error("Readiness check names must not be empty.");
    }
    if (readinessNames.has(name)) {
      throw new Error(`Duplicate readiness check name: ${name}`);
    }
    readinessNames.add(name);
  }

  const hasProtectedRoutes = Boolean(
    options.workspaceProjectService || options.conversationService,
  );
  if (
    environment === "production" &&
    hasProtectedRoutes &&
    !options.authAdapter
  ) {
    throw new Error(
      "An OIDC authentication adapter is required before registering protected routes in production.",
    );
  }

  if (
    environment === "production" &&
    hasProtectedRoutes &&
    options.resolveActor
  ) {
    throw new Error(
      "A custom actor resolver cannot override the configured OIDC authentication adapter in production.",
    );
  }

  const logger =
    options.logger ??
    (environment === "test"
      ? false
      : createStructuredLoggerOptions(options.logLevel ?? "info"));
  const metrics = options.metrics ?? createHttpMetrics();
  const requestStartTimes = new WeakMap<object, number>();
  const requestTraceContexts = new WeakMap<object, TraceCorrelation>();
  const requestSpans = new WeakMap<object, ServerRequestTrace>();

  const app = Fastify({
    logger,
    bodyLimit: 1_048_576,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    ajv: {
      customOptions: {
        removeAdditional: false,
      },
    },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.addHook("onRequest", (request, _reply, done) => {
    requestStartTimes.set(request, performance.now());
    const route = request.routeOptions.url ?? "unmatched";
    if (route === "/metrics" || route.startsWith("/health/")) {
      done();
      return;
    }

    const span = createServerRequestTrace(
      request.headers,
      request.method,
      route,
    );

    if (!span) {
      done();
      return;
    }

    span.setAttribute("pei.request.id", request.id);
    requestTraceContexts.set(request, {
      traceId: span.traceId,
      spanId: span.spanId,
    });
    requestSpans.set(request, span);
    span.run(done);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    const traceContext = requestTraceContexts.get(request);
    if (traceContext) reply.header("x-trace-id", traceContext.traceId);
    requestSpans.get(request)?.end(reply.statusCode);
    return payload;
  });

  app.addHook("onResponse", async (request, reply) => {
    const startedAt = requestStartTimes.get(request);
    const durationMs =
      startedAt === undefined ? 0 : Math.max(0, performance.now() - startedAt);
    const route = request.routeOptions.url ?? "unmatched";
    const statusCode = reply.statusCode;

    metrics.record({
      method: request.method,
      route,
      statusCode,
      durationMs,
    });

    const traceContext = requestTraceContexts.get(request);
    request.log.info(
      {
        requestId: request.id,
        method: request.method,
        route,
        statusCode,
        durationMs: Number(durationMs.toFixed(3)),
        ...(traceContext ? traceContext : {}),
      },
      "API request completed",
    );
  });

  if (options.metricsEnabled !== false) {
    app.get(
      "/metrics",
      {
        schema: {
          hide: true,
          summary: "Prometheus-compatible HTTP metrics",
        },
      },
      async (_request, reply) => {
        reply.type("text/plain; version=0.0.4; charset=utf-8");
        return metrics.renderPrometheus();
      },
    );
  }

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode =
      Number.isInteger(error.statusCode) &&
      (error.statusCode ?? 0) >= 400 &&
      (error.statusCode ?? 0) <= 599
        ? (error.statusCode as number)
        : 500;

    const issues = error.validation?.slice(0, 100).map((issue) => ({
      path: issue.instancePath || "/",
      message: issue.message ?? "Invalid request.",
      ...(issue.keyword ? { code: issue.keyword } : {}),
    }));

    const payload = {
      schemaVersion: "v1" as const,
      error: {
        code: errorCodeFor(statusCode),
        message: safeErrorMessage(statusCode),
        requestId: request.id,
        ...(issues && issues.length > 0 ? { issues } : {}),
      },
    };

    if (statusCode >= 500) {
      request.log.error(
        { errorName: error.name, statusCode },
        "API request failed",
      );
    }

    reply.code(statusCode).send(payload);
  });

  app.register(swagger, {
    openapi: {
      info: {
        title: "Product Engineering Intelligence API",
        description:
          "Operational API surface for the product engineering platform.",
        version: "0.1.0",
      },
    },
  });

  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send({
      schemaVersion: "v1",
      error: {
        code: "NOT_FOUND",
        message: "The requested resource was not found.",
        requestId: request.id,
      },
    });
  });

  app.register(async (instance) => {
    const routes = instance.withTypeProvider<TypeBoxTypeProvider>();

    routes.get(
      "/health/live",
      {
        schema: {
          tags: ["health"],
          summary: "Process liveness",
          response: { 200: LivenessResponseSchema },
        },
      },
      async (request) => ({
        status: "live" as const,
        requestId: request.id,
        uptimeSeconds: Math.max(0, process.uptime()),
      }),
    );

    routes.get(
      "/health/ready",
      {
        schema: {
          tags: ["health"],
          summary: "Dependency readiness",
          response: {
            200: ReadinessResponseSchema,
            503: ReadinessResponseSchema,
          },
        },
      },
      async (request, reply) => {
        const results = await Promise.all(
          readinessChecks.map(async (readinessCheck) => {
            try {
              await readinessCheck.check();
              return [readinessCheck.name, "ready"] as const;
            } catch {
              return [readinessCheck.name, "unavailable"] as const;
            }
          }),
        );

        const checks = Object.fromEntries(results);
        const ready = results.every(([, status]) => status === "ready");
        const payload = {
          status: ready ? ("ready" as const) : ("not_ready" as const),
          requestId: request.id,
          checks,
        };

        return reply.code(ready ? 200 : 503).send(payload);
      },
    );

    routes.get(
      "/openapi.json",
      {
        schema: {
          hide: true,
        },
      },
      async () => app.swagger(),
    );
  });

  if (options.workspaceProjectService || options.conversationService) {
    const authAdapter = options.authAdapter;
    const resolveActor: ResolveActor =
      options.resolveActor ??
      (authAdapter
        ? async (request) => {
            const authorizationHeader = request.headers.authorization;
            const identity = await authAdapter.authenticate({
              ...(typeof authorizationHeader === "string"
                ? { authorizationHeader }
                : {}),
            });
            return identity ? { actorId: identity.actorId } : null;
          }
        : async () => null);

    app.register(async (instance) => {
      if (options.workspaceProjectService) {
        registerWorkspaceProjectRoutes(instance, {
          service: options.workspaceProjectService,
          resolveActor,
        });
      }

      if (options.conversationService) {
        registerConversationRoutes(instance, {
          service: options.conversationService,
          resolveActor,
        });
      }
    });
  }

  return app;
}

export type ApiApp = ReturnType<typeof buildApp>;
