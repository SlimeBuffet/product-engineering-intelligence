import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { NodeSDK } from "@opentelemetry/sdk-node";
import type { Sampler, SpanExporter } from "@opentelemetry/sdk-trace";

import type { ObservabilityConfig } from "./config.js";

const INVALID_TRACE_ID = "00000000000000000000000000000000";

export interface StartObservabilityOptions {
  traceExporter?: SpanExporter;
  sampler?: Sampler;
}

export interface ObservabilityRuntime {
  enabled: boolean;
  flush(): Promise<void>;
  shutdown(): Promise<void>;
}

export function isActiveSpanRecording(): boolean {
  return trace.getSpan(context.active())?.isRecording() ?? false;
}

export interface ServerRequestTrace {
  traceId: string;
  spanId: string;
  traceFlags: number;
  run<T>(callback: () => T): T;
  setAttribute(name: string, value: string): void;
  end(statusCode: number): void;
}

export function createServerRequestTrace(
  headers: Record<string, string | string[] | undefined>,
  method: string,
  route: string,
): ServerRequestTrace | undefined {
  const parentContext = propagation.extract(context.active(), headers);
  const span = trace.getTracer("pei-api").startSpan(
    `${method} ${route}`,
    {
      kind: SpanKind.SERVER,
      attributes: {
        "http.request.method": method,
        "url.path": route,
        ...(route !== "unmatched" ? { "http.route": route } : {}),
      },
    },
    parentContext,
  );

  const spanContext = span.spanContext();
  if (spanContext.traceId === INVALID_TRACE_ID) {
    span.end();
    return undefined;
  }

  const requestContext = trace.setSpan(parentContext, span);

  return {
    traceId: spanContext.traceId,
    spanId: spanContext.spanId,
    traceFlags: spanContext.traceFlags,
    run: <T>(callback: () => T): T => context.with(requestContext, callback),
    setAttribute: (name, value) => span.setAttribute(name, value),
    end: (statusCode) => {
      span.setAttribute("http.response.status_code", statusCode);
      if (statusCode >= 500) {
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end();
    },
  };
}

export async function startObservability(
  config: ObservabilityConfig,
  options: StartObservabilityOptions = {},
): Promise<ObservabilityRuntime> {
  if (!config.enabled) {
    return {
      enabled: false,
      flush: async () => undefined,
      shutdown: async () => undefined,
    };
  }

  if (!options.traceExporter && !config.tracesEndpoint) {
    throw new Error(
      "An OTLP trace endpoint is required when observability is enabled.",
    );
  }

  const exporter =
    options.traceExporter ??
    new (
      await import("@opentelemetry/exporter-trace-otlp-http")
    ).OTLPTraceExporter({
      url: config.tracesEndpoint!,
      headers: config.headers,
    });
  const spanProcessor = new SimpleSpanProcessor({ exporter });
  const sdk = new NodeSDK({
    serviceName: config.serviceName,
    ...(options.sampler ? { sampler: options.sampler } : {}),
    spanProcessors: [spanProcessor],
    instrumentations: [
      new HttpInstrumentation({
        // The Fastify request hook creates the server span with a sanitized
        // route template. Keep HTTP client instrumentation for outgoing calls.
        ignoreIncomingRequestHook: () => true,
      }),
    ],
  });

  sdk.start();
  let closed = false;

  return {
    enabled: true,
    flush: async () => {
      if (closed) return;
      await spanProcessor.forceFlush();
    },
    shutdown: async () => {
      if (closed) return;
      await spanProcessor.forceFlush();
      closed = true;
      await sdk.shutdown();
    },
  };
}
