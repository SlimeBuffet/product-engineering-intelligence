# Observability Baseline

This baseline provides structured API logs, request/trace correlation, Prometheus-compatible HTTP metrics, and opt-in OpenTelemetry tracing.

## Safe defaults

- Metrics are enabled locally by default and exposed at `GET /metrics`.
- OpenTelemetry tracing is disabled unless `OTEL_ENABLED=true`.
- No prompts, messages, code, repository contents, authorization headers, or secret-bearing request fields are emitted as telemetry attributes or metric labels.
- HTTP metrics use the registered route template (for example, `/v1/workspaces/:workspaceId`), not the raw URL or query string.
- Health and metrics endpoints are excluded from automatic tracing.

## Environment

Configure these variables in `apps/api/.env`:

| Variable | Default | Purpose |
|---|---|---|
| `METRICS_ENABLED` | `true` | Enables the Prometheus metrics endpoint. |
| `OTEL_ENABLED` | `false` | Enables OpenTelemetry SDK and trace export. |
| `OTEL_SDK_DISABLED` | `false` | Standard SDK kill switch; overrides `OTEL_ENABLED`. |
| `OTEL_SERVICE_NAME` | `pei-api` | Resource service name. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | none | Base OTLP/HTTP endpoint; `/v1/traces` is appended. |
| `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` | derived from base endpoint | Exact OTLP traces endpoint. |
| `OTEL_EXPORTER_OTLP_HEADERS` | none | Comma-separated exporter headers in `key=value` form. |
| `OTEL_EXPORTER_OTLP_TRACES_HEADERS` | falls back to generic headers | Trace-specific exporter headers. |

Example for a local collector:

```dotenv
METRICS_ENABLED=true
OTEL_ENABLED=true
OTEL_SERVICE_NAME=pei-api
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
```

To disable tracing even when the environment enables it, set `OTEL_SDK_DISABLED=true`. Invalid endpoint schemes, embedded credentials, malformed headers, and invalid boolean values fail configuration rather than silently changing the export destination.

## Request correlation

Every API request receives a server-generated `requestId`. The ID is returned in the `x-request-id` response header and is included in structured completion logs. When an active trace exists, the API also returns `x-trace-id`; structured log records include `traceId` and `spanId`.

The API adds `pei.request.id` to the request span. The Fastify request hook explicitly extracts upstream `traceparent` context and runs the request handler inside that span's async context. Do not accept caller-supplied request IDs as authorization or identity evidence.

## Logs and redaction

The default Fastify/Pino logger uses structured JSON with a redaction list for authorization, cookies, API keys, passwords, tokens, client secrets, prompts, messages, instructions, code, diffs, and repository content. Redacted values are replaced with `[REDACTED]`.

Request completion logs include only request ID, HTTP method, registered route template, response status, duration, and available trace IDs. Error responses remain generic and do not include exception stacks or raw messages.

The redaction list is a baseline, not a substitute for reviewing any new fields added to log statements. Never log request bodies or raw model/repository content.

## Metrics

`GET /metrics` returns Prometheus text exposition with:

- `pei_http_requests_total`: count by method, route template, and status code.
- `pei_http_request_errors_total`: count of 4xx and 5xx responses.
- `pei_http_request_duration_ms`: histogram, sum, and count using bounded millisecond buckets.

Only route templates are recorded. Unmatched routes collapse into the `unmatched` label to avoid high-cardinality paths.

## Trace export

The API uses the OpenTelemetry Node SDK and HTTP client instrumentation. Fastify server spans are created explicitly in the request lifecycle hook: the hook extracts W3C trace context, creates a server span, and records only the route template plus the generated request ID. The span is ended when the response completes. Incoming generic HTTP server instrumentation is disabled to avoid duplicate spans and prevent raw URL/query attributes from being recorded; outgoing HTTP client instrumentation remains available. SDK startup occurs before the Fastify application is imported, and the SDK is shut down with graceful API shutdown.

For local development, run an OTLP/HTTP collector on `127.0.0.1:4318`, set `OTEL_ENABLED=true`, and configure the endpoint. In CI and tests, tracing can be disabled or an in-memory span exporter can be injected.

## Retention and data policy

This baseline does not configure a trace backend or retention policy. Configure sampling, access control, and retention at the collector/backend before production use. Do not export raw prompts, messages, tool arguments, repository file content, or credentials by default. Treat trace attributes and logs as operational metadata, not an audit record for secret-bearing content.
