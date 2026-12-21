import { createHash } from "node:crypto";

import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";

import { AuthenticationUnavailableError } from "./errors.js";
import type {
  AuthAdapter,
  AuthenticatedIdentity,
  OidcJwtAuthOptions,
} from "./types.js";

const INVALID_TOKEN_ERROR_NAMES = new Set([
  "JWTInvalid",
  "JWSInvalid",
  "JWTExpired",
  "JWTClaimValidationFailed",
  "JWSSignatureVerificationFailed",
  "JOSEAlgNotAllowed",
  "JWKSNoMatchingKey",
]);

const DEFAULT_ALLOWED_ALGORITHMS = ["RS256", "ES256"] as const;
const MAX_AUTHORIZATION_HEADER_LENGTH = 16_384;

function parseTrustedUrl(
  value: string,
  field: string,
  allowInsecureLoopback: boolean,
): URL {
  if (!value || value !== value.trim()) {
    throw new Error(
      `${field} must be a valid absolute URL without surrounding whitespace.`,
    );
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${field} must be a valid absolute URL.`);
  }

  const isLoopback =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]";

  if (
    url.protocol !== "https:" &&
    !(allowInsecureLoopback && isLoopback && url.protocol === "http:")
  ) {
    throw new Error(
      `${field} must use HTTPS outside an explicitly permitted loopback environment.`,
    );
  }

  if (url.username || url.password || url.hash) {
    throw new Error(`${field} must not contain credentials or a fragment.`);
  }

  if (field === "AUTH_ISSUER" && url.search) {
    throw new Error("AUTH_ISSUER must not contain query parameters.");
  }

  return url;
}

function parseBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (
    !authorizationHeader ||
    authorizationHeader.length > MAX_AUTHORIZATION_HEADER_LENGTH
  ) {
    return null;
  }

  const match =
    /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(
      authorizationHeader.trim(),
    );
  return match?.[1] ?? null;
}

function createActorId(issuer: string, subject: string): string {
  const digest = createHash("sha256")
    .update(issuer)
    .update("\0")
    .update(subject)
    .digest("hex");
  return `act_${digest}`;
}

function parseScopes(scopeClaim: unknown): string[] {
  if (typeof scopeClaim !== "string") return [];
  return [...new Set(scopeClaim.split(/\s+/).filter(Boolean))].slice(0, 100);
}

export class OidcJwtAuthAdapter implements AuthAdapter {
  readonly #issuer: string;
  readonly #audience: string;
  readonly #jwks: ReturnType<typeof createRemoteJWKSet>;
  readonly #allowedAlgorithms: readonly ("RS256" | "ES256")[];
  readonly #clockToleranceSeconds: number;
  readonly #maxTokenAgeSeconds: number;

  constructor(options: OidcJwtAuthOptions) {
    const algorithms = options.allowedAlgorithms ?? DEFAULT_ALLOWED_ALGORITHMS;
    if (
      algorithms.length === 0 ||
      !algorithms.includes("RS256") ||
      algorithms.some(
        (algorithm) => algorithm !== "RS256" && algorithm !== "ES256",
      )
    ) {
      throw new Error(
        "Only RS256 and ES256 token signatures are supported, and RS256 must remain enabled for RFC 9068.",
      );
    }

    const allowInsecureLoopback = options.allowInsecureLoopback ?? false;
    parseTrustedUrl(options.issuer, "AUTH_ISSUER", allowInsecureLoopback);
    const jwksUrl = parseTrustedUrl(
      options.jwksUrl,
      "AUTH_JWKS_URL",
      allowInsecureLoopback,
    );

    if (
      !options.audience.trim() ||
      options.audience.length > 256 ||
      options.audience !== options.audience.trim()
    ) {
      throw new Error(
        "AUTH_AUDIENCE must contain 1-256 non-whitespace-padded characters.",
      );
    }

    const clockToleranceSeconds = options.clockToleranceSeconds ?? 5;
    if (
      !Number.isInteger(clockToleranceSeconds) ||
      clockToleranceSeconds < 0 ||
      clockToleranceSeconds > 60
    ) {
      throw new Error(
        "clockToleranceSeconds must be an integer between 0 and 60.",
      );
    }

    const maxTokenAgeSeconds = options.maxTokenAgeSeconds ?? 3600;
    if (
      !Number.isInteger(maxTokenAgeSeconds) ||
      maxTokenAgeSeconds < 60 ||
      maxTokenAgeSeconds > 86_400
    ) {
      throw new Error(
        "maxTokenAgeSeconds must be an integer between 60 and 86400.",
      );
    }

    const jwksTimeoutMs = options.jwksTimeoutMs ?? 5_000;
    if (
      !Number.isInteger(jwksTimeoutMs) ||
      jwksTimeoutMs < 500 ||
      jwksTimeoutMs > 30_000
    ) {
      throw new Error(
        "jwksTimeoutMs must be an integer between 500 and 30000.",
      );
    }

    const jwksCacheMaxAgeMs = options.jwksCacheMaxAgeMs ?? 300_000;
    if (
      !Number.isInteger(jwksCacheMaxAgeMs) ||
      jwksCacheMaxAgeMs < 30_000 ||
      jwksCacheMaxAgeMs > 3_600_000
    ) {
      throw new Error(
        "jwksCacheMaxAgeMs must be an integer between 30000 and 3600000.",
      );
    }

    // OIDC issuer identifiers are compared as exact strings. URL serialization
    // can normalize case or default ports and would change the trusted issuer.
    this.#issuer = options.issuer;
    this.#audience = options.audience;
    this.#allowedAlgorithms = [...new Set(algorithms)];
    this.#clockToleranceSeconds = clockToleranceSeconds;
    this.#maxTokenAgeSeconds = maxTokenAgeSeconds;
    this.#jwks = createRemoteJWKSet(jwksUrl, {
      [customFetch]: (input, init) =>
        fetch(input, { ...init, redirect: "error" }),
      timeoutDuration: jwksTimeoutMs,
      cooldownDuration: 30_000,
      cacheMaxAge: jwksCacheMaxAgeMs,
    });
  }

  async authenticate(request: {
    authorizationHeader?: string;
  }): Promise<AuthenticatedIdentity | null> {
    const token = parseBearerToken(request.authorizationHeader);
    if (!token) return null;

    try {
      const { payload, protectedHeader } = await jwtVerify(token, this.#jwks, {
        issuer: this.#issuer,
        audience: this.#audience,
        algorithms: [...this.#allowedAlgorithms],
        requiredClaims: ["exp", "iat", "sub", "client_id", "jti"],
        clockTolerance: this.#clockToleranceSeconds,
        maxTokenAge: this.#maxTokenAgeSeconds,
      });

      const tokenType = protectedHeader.typ;
      if (
        typeof tokenType !== "string" ||
        (tokenType.toLowerCase() !== "at+jwt" &&
          tokenType.toLowerCase() !== "application/at+jwt")
      ) {
        return null;
      }

      if (
        typeof payload.sub !== "string" ||
        !payload.sub.trim() ||
        typeof payload["client_id"] !== "string" ||
        !payload["client_id"].trim() ||
        typeof payload.jti !== "string" ||
        !payload.jti.trim() ||
        typeof payload.iat !== "number" ||
        typeof payload.exp !== "number" ||
        payload.iat >
          Math.floor(Date.now() / 1000) + this.#clockToleranceSeconds ||
        payload.exp <= payload.iat
      ) {
        return null;
      }

      return {
        actorId: createActorId(this.#issuer, payload.sub),
        issuer: this.#issuer,
        subject: payload.sub,
        scopes: parseScopes(payload["scope"]),
        issuedAt: payload.iat,
        expiresAt: payload.exp,
      };
    } catch (error) {
      if (error instanceof Error && INVALID_TOKEN_ERROR_NAMES.has(error.name)) {
        return null;
      }

      throw new AuthenticationUnavailableError();
    }
  }
}
