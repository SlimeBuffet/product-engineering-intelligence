import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { FastifyOtelInstrumentation } from "@fastify/otel";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { SpanExporter } from "@opentelemetry/sdk-trace";
import type { FastifyPluginCallback } from "fastify";

import type { ObservabilityConfig } from "./config.js";

export interface StartObservabilityOptions {
  traceExporter?: SpanExporter;
}

export interface ObservabilityRuntime {
  enabled: boolean;
  fastifyPlugin?: FastifyPluginCallback;
  shutdown(): Promise<void>;
}

export async function startObservability(
  config: ObservabilityConfig,
  options: StartObservabilityOptions = {},
): Promise<ObservabilityRuntime> {
  if (!config.enabled) {
    return {
      enabled: false,
      shutdown: async () => undefined,
    };
  }

  if (!options.traceExporter && !config.tracesEndpoint) {
    throw new Error("An OTLP trace endpoint is required when observability is enabled.");
  }

  const instrumentation = new FastifyOtelInstrumentation({
    instrumentHooks: false,
    ignorePaths: ({ url }: { url: string; method: string }) => {
      const path = url.split("?")[0] ?? "";
      return path === "/metrics" || path.startsWith("/health/");
    },
  });
  const sdk = new NodeSDK({
    serviceName: config.serviceName,
    traceExporter:
      options.traceExporter ??
      // The endpoint is validated by loadObservabilityConfig before SDK startup.
      new (await import("@opentelemetry/exporter-trace-otlp-http")).OTLPTraceExporter({
        url: config.tracesEndpoint!,
        headers: config.headers,
      }),
    instrumentations: [
      new HttpInstrumentation({
        // Fastify instrumentation creates the server span and extracts traceparent.
        // Skip the duplicate HTTP server span; keep HTTP client instrumentation.
        ignoreIncomingRequestHook: () => true,
      }),
      instrumentation,
    ],
  });

  await sdk.start();
  let closed = false;

  return {
    enabled: true,
    fastifyPlugin: instrumentation.plugin(),
    shutdown: async () => {
      if (closed) return;
      closed = true;
      await sdk.shutdown();
    },
  };
}
