export type RuntimeEnvironment = "development" | "test" | "production";

export interface ApiConfig {
  environment: RuntimeEnvironment;
  host: string;
  port: number;
  metricsEnabled: boolean;
}

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ApiConfig {
  const rawPort = environment["PORT"] ?? "3001";
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const rawEnvironment = environment["NODE_ENV"] ?? "development";
  if (
    rawEnvironment !== "development" &&
    rawEnvironment !== "test" &&
    rawEnvironment !== "production"
  ) {
    throw new Error("NODE_ENV must be development, test, or production.");
  }

  const rawMetricsEnabled = environment["METRICS_ENABLED"] ?? "true";
  if (rawMetricsEnabled !== "true" && rawMetricsEnabled !== "false") {
    throw new Error("METRICS_ENABLED must be true or false.");
  }
  const metricsEnabled = rawMetricsEnabled === "true";

  const host = environment["HOST"]?.trim() || "127.0.0.1";

  return {
    environment: rawEnvironment,
    host,
    port,
    metricsEnabled,
  };
}
