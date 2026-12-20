export interface ObservabilityConfig {
  enabled: boolean;
  serviceName: string;
  tracesEndpoint?: string;
  headers: Record<string, string>;
}

function readBoolean(
  value: string | undefined,
  fallback: boolean,
  name: string,
): boolean {
  if (value === undefined || value.trim() === "") return fallback;

  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;

  throw new Error(`${name} must be true or false.`);
}

function validateEndpoint(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("OpenTelemetry trace endpoint must be a valid URL.");
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error(
      "OpenTelemetry trace endpoint must be an HTTP(S) URL without embedded credentials or fragments.",
    );
  }

  return url.toString();
}

function appendSignalPath(baseEndpoint: string, signal: "traces"): string {
  const url = new URL(baseEndpoint);
  const basePath = url.pathname.replace(/\/+$/, "");
  url.pathname = `${basePath}/v1/${signal}`;
  return url.toString();
}

function parseHeaders(raw: string | undefined): Record<string, string> {
  if (!raw?.trim()) return {};

  const headers: Record<string, string> = {};
  for (const entry of raw.split(",")) {
    const separator = entry.indexOf("=");
    if (separator <= 0) {
      throw new Error(
        "OpenTelemetry exporter headers must use comma-separated key=value pairs.",
      );
    }

    const name = entry.slice(0, separator).trim();
    const value = entry.slice(separator + 1).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || !value) {
      throw new Error(
        "OpenTelemetry exporter headers contain an invalid entry.",
      );
    }
    headers[name] = value;
  }

  return headers;
}

export function loadObservabilityConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ObservabilityConfig {
  const requested = readBoolean(
    environment["OTEL_ENABLED"],
    false,
    "OTEL_ENABLED",
  );
  const disabled = readBoolean(
    environment["OTEL_SDK_DISABLED"],
    false,
    "OTEL_SDK_DISABLED",
  );
  const enabled = requested && !disabled;
  const serviceName = environment["OTEL_SERVICE_NAME"]?.trim() || "pei-api";

  if (serviceName.length > 128) {
    throw new Error("OTEL_SERVICE_NAME must be 128 characters or fewer.");
  }

  const specificEndpoint =
    environment["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"]?.trim();
  const baseEndpoint = environment["OTEL_EXPORTER_OTLP_ENDPOINT"]?.trim();
  let tracesEndpoint: string | undefined;

  if (specificEndpoint) {
    tracesEndpoint = validateEndpoint(specificEndpoint);
  } else if (baseEndpoint) {
    tracesEndpoint = validateEndpoint(appendSignalPath(baseEndpoint, "traces"));
  } else if (enabled) {
    tracesEndpoint = "http://localhost:4318/v1/traces";
  }

  const headers = parseHeaders(
    environment["OTEL_EXPORTER_OTLP_TRACES_HEADERS"] ??
      environment["OTEL_EXPORTER_OTLP_HEADERS"],
  );

  return {
    enabled,
    serviceName,
    ...(tracesEndpoint ? { tracesEndpoint } : {}),
    headers,
  };
}
