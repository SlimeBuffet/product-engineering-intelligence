import assert from "node:assert/strict";
import test from "node:test";

import { createHttpMetrics } from "../dist/index.js";

test("HTTP metrics aggregate request count, errors, and duration buckets", () => {
  const metrics = createHttpMetrics();
  metrics.record({
    method: "GET",
    route: "/v1/workspaces",
    statusCode: 200,
    durationMs: 12,
  });
  metrics.record({
    method: "GET",
    route: "/v1/workspaces",
    statusCode: 200,
    durationMs: 260,
  });
  metrics.record({
    method: "POST",
    route: "/v1/projects",
    statusCode: 500,
    durationMs: 1_200,
  });

  const output = metrics.renderPrometheus();
  assert.match(
    output,
    /pei_http_requests_total\{method="GET",route="\/v1\/workspaces",status_code="200"\} 2/,
  );
  assert.match(
    output,
    /pei_http_request_errors_total\{method="POST",route="\/v1\/projects",status_code="500"\} 1/,
  );
  assert.match(
    output,
    /pei_http_request_duration_ms_bucket\{method="GET",route="\/v1\/workspaces",status_code="200",le="25"\} 1/,
  );
  assert.match(
    output,
    /pei_http_request_duration_ms_bucket\{method="GET",route="\/v1\/workspaces",status_code="200",le="\+Inf"\} 2/,
  );
});

test("metric labels use route templates and escape label values", () => {
  const metrics = createHttpMetrics();
  metrics.record({
    method: "get",
    route: "/v1/items/:itemId",
    statusCode: 404,
    durationMs: -5,
  });
  metrics.record({
    method: "GET",
    route: "/v1/items?id=raw-user-value",
    statusCode: 404,
    durationMs: Number.NaN,
  });

  const output = metrics.renderPrometheus();
  assert.match(output, /route="\/v1\/items\/:itemId"/);
  assert.match(output, /route="unmatched"/);
  assert.doesNotMatch(output, /raw-user-value/);
});
