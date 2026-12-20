# ADR-0007: Observability Baseline

- Status: Accepted for the initial API baseline
- Date: 2026-12-20
- Decision owners: Project maintainers
- Scope: API logging, request correlation, metrics, and distributed tracing

## Context

The API and future provider/agent components need a consistent operational signal before model and workflow integrations expand. Logs and telemetry may contain sensitive prompts, repository content, credentials, and identifiers, so collection must be bounded and safe by default.

## Decision

1. Use Fastify's structured Pino logger with an explicit redaction policy.
2. Generate request IDs at the API boundary. Return `x-request-id` and include the value in request completion logs and active trace attributes.
3. Use Prometheus text exposition for bounded HTTP request count, error count, and duration histogram metrics. Metric labels use registered route templates, not raw URLs or request payload values.
4. Use OpenTelemetry Node SDK with outgoing HTTP client instrumentation and an explicit Fastify request-span hook. The hook extracts W3C `traceparent`, creates a server span using a route template, and ends it on response. Generic incoming HTTP server instrumentation is disabled to avoid duplicate spans and raw request URLs. Trace export is opt-in and uses OTLP/HTTP.
5. Initialize the OpenTelemetry SDK before dynamically importing the Fastify application. Create server spans explicitly in Fastify's request lifecycle and shut down the SDK during graceful API shutdown.
6. Do not export prompts, messages, code, repository content, tool arguments, or credentials as telemetry by default. Health and metrics endpoints are excluded from automatic tracing.
7. Keep trace export disabled by default. A standard SDK disable flag can disable export even when local configuration requests it.

## Alternatives considered

- **Logs only:** insufficient for cross-service trace propagation and timing analysis.
- **Prometheus client and external metrics server:** deferred; the initial bounded in-process metrics registry avoids an additional runtime dependency and supports the required HTTP baseline.
- **Always-on tracing:** rejected because no collector, sampling policy, retention policy, or production backend has been approved yet.
- **Raw URL and request-body telemetry:** rejected due to privacy exposure and uncontrolled label cardinality.

## Consequences

- Local development can inspect request counts, errors, and latency at `/metrics`.
- Operators must configure an OTLP/HTTP collector and backend before enabling tracing outside local experiments.
- Redaction rules must be reviewed whenever new fields are logged.
- Metrics are process-local and reset on restart; they are not a durable analytics store.
- Production rollout still requires collector authentication, sampling, backend access controls, and retention decisions.

## Validation

CI validates formatting, architecture boundaries, TypeScript, unit tests, integration tests, and package builds. Tests cover configuration safety, metrics behavior, log redaction, and W3C trace context propagation through the Fastify API.
