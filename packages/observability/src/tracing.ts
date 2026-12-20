import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { FastifyOtelInstrumentation } from "@fastify/otel";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { SpanExporter } from "@opentelemetry/sdk-trace";

import type { ObservabilityConfig } from "./config.js";

export interface StartObservabilityOptions {
  traceExporter?: SpanExporter;
}

export interface ObservabilityRuntime {
  enabled: boolean;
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
    registerOnInitialization: true,
    instrumentHooks: false,
    ignorePaths: ({ url }: { url: string; method: string }) =>\n      url === "/metrics" || url.startsWith("/health/"),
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
        ignoreIncomingRequestHook: (request) => {
          const url = request.url ?? "";
          return url === "/metrics" || url.startsWith("/health/");
        },
      }),
      instrumentation,
    ],
  });

  await sdk.start();
  let closed = false;

  return {
    enabled: true,
    shutdown: async () => {
      if (closed) return;
      closed = true;
      await sdk.shutdown();
    },
  };
}
