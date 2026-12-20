import assert from "node:assert/strict";
import { context, propagation, trace } from "@opentelemetry/api";
import { PassThrough } from "node:stream";
import test from "node:test";

import {
  AlwaysOnSampler,
  InMemorySpanExporter,
} from "@opentelemetry/sdk-trace";
import { buildApp } from "../dist/app.js";
import {
  createServerRequestTrace,
  createStructuredLoggerOptions,
  getActiveTraceContext,
  isActiveSpanRecording,
  loadObservabilityConfig,
  startObservability,
} from "@pei/observability";

test("metrics endpoint reports bounded route-template request metrics", async (t) => {
  const app = buildApp({ environment: "test", metricsEnabled: true });
  app.get("/__test/failure", async () => {
    throw new Error("private payload must never become a metric label");
  });
  t.after(() => app.close());

  await app.inject({ method: "GET", url: "/health/live" });
  await app.inject({
    method: "GET",
    url: "/__test/failure?token=must-not-appear",
  });
  const response = await app.inject({ method: "GET", url: "/metrics" });
  const output = response.body;

  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /text\/plain/);
  assert.match(output, /pei_http_requests_total/);
  assert.match(output, /method="GET",route="\/health\/live",status_code="200"/);
  assert.match(output, /pei_http_request_errors_total/);
  assert.match(output, /route="\/__test\/failure",status_code="500"/);
  assert.match(output, /pei_http_request_duration_ms_bucket/);
  assert.doesNotMatch(output, /must-not-appear|private payload/);
});

test("metrics endpoint can be disabled", async (t) => {
  const app = buildApp({ environment: "test", metricsEnabled: false });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/metrics" });
  assert.equal(response.statusCode, 404);
});

test("structured logger redacts credentials and sensitive product content", async (t) => {
  const stream = new PassThrough();
  const chunks = [];
  stream.on("data", (chunk) => chunks.push(chunk.toString("utf8")));
  const app = buildApp({
    environment: "development",
    logger: createStructuredLoggerOptions("info", stream),
  });
  t.after(async () => {
    await app.close();
    stream.end();
  });

  app.log.info(
    {
      req: {
        headers: {
          authorization: "Bearer authorization-secret",
          "x-api-key": "header-api-key-secret",
          cookie: "session-cookie-secret",
        },
        body: {
          password: "body-password-secret",
          prompt: "raw-user-prompt-secret",
          messages: [{ content: "private-message-secret" }],
        },
      },
      apiKey: "top-level-api-key-secret",
      clientSecret: "top-level-client-secret",
    },
    "redaction test",
  );
  await new Promise((resolve) => setImmediate(resolve));

  const output = chunks.join("");
  assert.ok(output.includes("[REDACTED]"));
  for (const secret of [
    "authorization-secret",
    "header-api-key-secret",
    "session-cookie-secret",
    "body-password-secret",
    "raw-user-prompt-secret",
    "private-message-secret",
    "top-level-api-key-secret",
    "top-level-client-secret",
  ]) {
    assert.equal(output.includes(secret), false, `log leaked ${secret}`);
  }
});

test("traceparent is propagated into Fastify spans and the response header", async (t) => {
  const previousSdkDisabled = process.env.OTEL_SDK_DISABLED;
  process.env.OTEL_SDK_DISABLED = "false";
  // Node's test process may have a global API provider registered by another
  // test module. Reset the API globals so this exporter owns the provider.
  context.disable();
  propagation.disable();
  trace.disable();
  const exporter = new InMemorySpanExporter();
  const runtime = await startObservability(
    loadObservabilityConfig({ OTEL_ENABLED: "true" }),
    {
      traceExporter: exporter,
      sampler: new AlwaysOnSampler(),
    },
  );
  const app = buildApp({ environment: "test" });
  app.get("/__test/trace/:recordId", async () => ({
    ok: true,
    activeTraceId: getActiveTraceContext()?.traceId,
    activeSpanRecording: isActiveSpanRecording(),
  }));
  t.after(async () => {
    await app.close();
    await runtime.shutdown();
    if (previousSdkDisabled === undefined) {
      delete process.env.OTEL_SDK_DISABLED;
    } else {
      process.env.OTEL_SDK_DISABLED = previousSdkDisabled;
    }
  });

  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const response = await app.inject({
    method: "GET",
    url: "/__test/trace/sensitive-record?access_token=query-secret-must-not-be-recorded",
    headers: {
      traceparent: `00-${traceId}-00f067aa0ba902b7-01`,
    },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["x-trace-id"], traceId);
  assert.ok(response.headers["x-request-id"]);
  assert.equal(response.json().activeTraceId, traceId);
  assert.equal(response.json().activeSpanRecording, true);

  const exporterProbe = createServerRequestTrace(
    {},
    "GET",
    "/__test/export-probe",
  );
  assert.ok(exporterProbe);
  assert.equal(exporterProbe.traceFlags & 1, 1);
  exporterProbe.end(204);

  await runtime.flush();
  const spans = exporter.getFinishedSpans();
  assert.ok(spans.some((span) => span.name === "GET /__test/export-probe"));
  assert.ok(spans.length > 0);
  assert.ok(spans.some((span) => span.spanContext().traceId === traceId));
  assert.ok(
    spans.some(
      (span) =>
        span.spanContext().traceId === traceId &&
        span.attributes["pei.request.id"] ===
          response.headers["x-request-id"] &&
        span.attributes["url.path"] === "/__test/trace/:recordId",
    ),
  );
  assert.equal(
    spans.some((span) =>
      JSON.stringify(span.attributes).includes(
        "query-secret-must-not-be-recorded",
      ),
    ),
    false,
  );

  await runtime.shutdown();
});
