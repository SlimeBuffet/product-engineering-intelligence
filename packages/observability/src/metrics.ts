const DURATION_BUCKETS_MS = [
  5, 10, 25, 50, 100, 250, 500, 1_000, 2_500, 5_000,
] as const;

export interface HttpMetricInput {
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
}

interface HttpMetricAggregate {
  method: string;
  route: string;
  statusCode: number;
  count: number;
  errors: number;
  durationSumMs: number;
  buckets: number[];
}

export interface HttpMetrics {
  record(input: HttpMetricInput): void;
  renderPrometheus(): string;
}

function escapeLabel(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function normalizeRoute(route: string): string {
  const value = route.trim();
  if (
    !value ||
    value.length > 256 ||
    value.includes("?") ||
    value.includes("\n")
  ) {
    return "unmatched";
  }
  return value.startsWith("/") ? value : "unmatched";
}

function labels(metric: HttpMetricAggregate): string {
  return `method="${escapeLabel(metric.method)}",route="${escapeLabel(metric.route)}",status_code="${metric.statusCode}"`;
}

export function createHttpMetrics(): HttpMetrics {
  const aggregates = new Map<string, HttpMetricAggregate>();

  function record(input: HttpMetricInput): void {
    const method =
      input.method
        .trim()
        .toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 16) || "OTHER";
    const route = normalizeRoute(input.route);
    const statusCode = Number.isInteger(input.statusCode)
      ? Math.min(599, Math.max(100, input.statusCode))
      : 500;
    const durationMs = Number.isFinite(input.durationMs)
      ? Math.max(0, input.durationMs)
      : 0;
    const key = JSON.stringify([method, route, statusCode]);

    let aggregate = aggregates.get(key);
    if (!aggregate) {
      aggregate = {
        method,
        route,
        statusCode,
        count: 0,
        errors: 0,
        durationSumMs: 0,
        buckets: DURATION_BUCKETS_MS.map(() => 0),
      };
      aggregates.set(key, aggregate);
    }

    aggregate.count += 1;
    if (statusCode >= 400) aggregate.errors += 1;
    aggregate.durationSumMs += durationMs;

    DURATION_BUCKETS_MS.forEach((boundary, index) => {
      if (durationMs <= boundary) {
        aggregate!.buckets[index] = (aggregate!.buckets[index] ?? 0) + 1;
      }
    });
  }

  function renderPrometheus(): string {
    const rows = [...aggregates.values()].sort(
      (left, right) =>
        left.method.localeCompare(right.method) ||
        left.route.localeCompare(right.route) ||
        left.statusCode - right.statusCode,
    );
    const output = [
      "# HELP pei_http_requests_total Total HTTP requests handled by the API.",
      "# TYPE pei_http_requests_total counter",
    ];

    for (const row of rows) {
      output.push(`pei_http_requests_total{${labels(row)}} ${row.count}`);
    }

    output.push(
      "# HELP pei_http_request_errors_total HTTP responses with status 4xx or 5xx.",
      "# TYPE pei_http_request_errors_total counter",
    );
    for (const row of rows) {
      if (row.errors > 0) {
        output.push(
          `pei_http_request_errors_total{${labels(row)}} ${row.errors}`,
        );
      }
    }

    output.push(
      "# HELP pei_http_request_duration_ms HTTP request duration in milliseconds.",
      "# TYPE pei_http_request_duration_ms histogram",
    );
    for (const row of rows) {
      const baseLabels = labels(row);
      DURATION_BUCKETS_MS.forEach((boundary, index) => {
        output.push(
          `pei_http_request_duration_ms_bucket{${baseLabels},le="${boundary}"} ${row.buckets[index]}`,
        );
      });
      output.push(
        `pei_http_request_duration_ms_bucket{${baseLabels},le="+Inf"} ${row.count}`,
        `pei_http_request_duration_ms_sum{${baseLabels}} ${row.durationSumMs.toFixed(3)}`,
        `pei_http_request_duration_ms_count{${baseLabels}} ${row.count}`,
      );
    }

    return `${output.join("\n")}\n`;
  }

  return { record, renderPrometheus };
}
