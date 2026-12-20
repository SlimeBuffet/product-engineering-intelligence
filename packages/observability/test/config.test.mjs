import assert from "node:assert/strict";
import test from "node:test";

import { loadObservabilityConfig } from "../dist/index.js";

test("OpenTelemetry is safely disabled by default", () => {
  assert.deepEqual(loadObservabilityConfig({}), {
    enabled: false,
    serviceName: "pei-api",
    headers: {},
  });
});

test("OpenTelemetry can use a base OTLP endpoint and protected headers", () => {
  assert.deepEqual(
    loadObservabilityConfig({
      OTEL_ENABLED: "true",
      OTEL_SERVICE_NAME: "pei-api-test",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
      OTEL_EXPORTER_OTLP_HEADERS:
        "authorization=Bearer test-secret,x-tenant=test",
    }),
    {
      enabled: true,
      serviceName: "pei-api-test",
      tracesEndpoint: "http://127.0.0.1:4318/v1/traces",
      headers: {
        authorization: "Bearer test-secret",
        "x-tenant": "test",
      },
    },
  );
});

test("signal-specific trace endpoint overrides the base endpoint", () => {
  const config = loadObservabilityConfig({
    OTEL_ENABLED: "true",
    OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector:4318",
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:
      "https://collector.example/v1/custom-traces",
  });

  assert.equal(
    config.tracesEndpoint,
    "https://collector.example/v1/custom-traces",
  );
});

test("standard SDK disable flag overrides local enablement", () => {
  const config = loadObservabilityConfig({
    OTEL_ENABLED: "true",
    OTEL_SDK_DISABLED: "true",
  });

  assert.equal(config.enabled, false);
});

test("invalid endpoint, boolean and header configuration fails safely", () => {
  assert.throws(
    () => loadObservabilityConfig({ OTEL_ENABLED: "sometimes" }),
    /OTEL_ENABLED must be true or false/,
  );
  assert.throws(
    () =>
      loadObservabilityConfig({
        OTEL_ENABLED: "true",
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "file:///tmp/traces",
      }),
    /HTTP\(S\) URL/,
  );
  assert.throws(
    () =>
      loadObservabilityConfig({
        OTEL_EXPORTER_OTLP_HEADERS: "missing-equals",
      }),
    /key=value pairs/,
  );
});
