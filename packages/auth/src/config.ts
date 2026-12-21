import { OidcJwtAuthAdapter } from "./oidc-jwt-auth-adapter.js";

export interface AuthenticationEnvironment {
  NODE_ENV?: string;
  AUTH_ISSUER?: string;
  AUTH_AUDIENCE?: string;
  AUTH_JWKS_URL?: string;
  AUTH_MAX_TOKEN_AGE_SECONDS?: string;
  AUTH_CLOCK_TOLERANCE_SECONDS?: string;
  AUTH_JWKS_TIMEOUT_MS?: string;
  AUTH_JWKS_CACHE_MAX_AGE_MS?: string;
  AUTH_ALLOWED_ALGORITHMS?: string;
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  field: string,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value ?? String(fallback));
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(
      `${field} must be an integer between ${minimum} and ${maximum}.`,
    );
  }
  return parsed;
}

export function createAuthAdapterFromEnvironment(
  environment: AuthenticationEnvironment,
): OidcJwtAuthAdapter | undefined {
  const issuer = environment.AUTH_ISSUER?.trim();
  const audience = environment.AUTH_AUDIENCE?.trim();
  const jwksUrl = environment.AUTH_JWKS_URL?.trim();
  const values = [issuer, audience, jwksUrl];
  const configuredCount = values.filter(Boolean).length;

  if (configuredCount === 0) {
    if (environment.NODE_ENV === "production") {
      throw new Error(
        "OIDC authentication must be configured before starting in production.",
      );
    }
    return undefined;
  }

  if (!issuer || !audience || !jwksUrl) {
    throw new Error(
      "AUTH_ISSUER, AUTH_AUDIENCE, and AUTH_JWKS_URL must be configured together.",
    );
  }

  const allowedAlgorithms = [
    ...new Set(
      (environment.AUTH_ALLOWED_ALGORITHMS ?? "RS256,ES256")
        .split(",")
        .map((algorithm) => algorithm.trim())
        .filter(Boolean),
    ),
  ];

  if (
    allowedAlgorithms.length === 0 ||
    !allowedAlgorithms.includes("RS256") ||
    allowedAlgorithms.some(
      (algorithm) => algorithm !== "RS256" && algorithm !== "ES256",
    )
  ) {
    throw new Error(
      "AUTH_ALLOWED_ALGORITHMS must include RS256 and may contain only RS256 and ES256.",
    );
  }

  const runtime = environment.NODE_ENV ?? "development";

  return new OidcJwtAuthAdapter({
    issuer: issuer!,
    audience: audience,
    jwksUrl: jwksUrl,
    allowedAlgorithms: allowedAlgorithms as ("RS256" | "ES256")[],
    maxTokenAgeSeconds: boundedInteger(
      environment.AUTH_MAX_TOKEN_AGE_SECONDS,
      3600,
      "AUTH_MAX_TOKEN_AGE_SECONDS",
      60,
      86_400,
    ),
    clockToleranceSeconds: boundedInteger(
      environment.AUTH_CLOCK_TOLERANCE_SECONDS,
      5,
      "AUTH_CLOCK_TOLERANCE_SECONDS",
      0,
      60,
    ),
    jwksTimeoutMs: boundedInteger(
      environment.AUTH_JWKS_TIMEOUT_MS,
      5000,
      "AUTH_JWKS_TIMEOUT_MS",
      500,
      30_000,
    ),
    jwksCacheMaxAgeMs: boundedInteger(
      environment.AUTH_JWKS_CACHE_MAX_AGE_MS,
      300_000,
      "AUTH_JWKS_CACHE_MAX_AGE_MS",
      30_000,
      3_600_000,
    ),
    allowInsecureLoopback: runtime === "development" || runtime === "test",
  });
}
