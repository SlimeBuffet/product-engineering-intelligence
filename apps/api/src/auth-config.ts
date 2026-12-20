export interface AuthConfig {
  baseURL: string;
  trustedOrigins: string[];
  secret: string;
  allowSignUp: boolean;
  secureCookies: boolean;
}

function parseAbsoluteUrl(value: string, field: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${field} must be an absolute URL.`);
  }

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${field} must be an HTTP(S) URL without credentials, query, or fragment.`);
  }
  return url;
}

function parseTrustedOrigins(
  raw: string | undefined,
  baseURL: URL,
): string[] {
  if (!raw?.trim()) return [baseURL.origin];

  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (values.length === 0 || values.includes("*")) {
    throw new Error("AUTH_TRUSTED_ORIGINS must contain explicit origins and cannot use a wildcard.");
  }

  const origins = new Set<string>([baseURL.origin]);
  for (const value of values) {
    const url = parseAbsoluteUrl(value, "AUTH_TRUSTED_ORIGINS entry");
    if (url.pathname !== "/" || url.origin !== value.replace(/\/$/, "")) {
      throw new Error("AUTH_TRUSTED_ORIGINS entries must be origins only, without paths.");
    }
    origins.add(url.origin);
  }

  return [...origins];
}

export function loadAuthConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AuthConfig {
  const nodeEnvironment = environment["NODE_ENV"] ?? "development";
  const baseURLValue =
    environment["BETTER_AUTH_URL"] ?? "http://127.0.0.1:3001";
  const baseURL = parseAbsoluteUrl(baseURLValue, "BETTER_AUTH_URL");
  const secret = environment["BETTER_AUTH_SECRET"]?.trim() ?? "";

  if (secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must contain at least 32 characters.");
  }

  if (nodeEnvironment === "production" && baseURL.protocol !== "https:") {
    throw new Error("BETTER_AUTH_URL must use HTTPS in production.");
  }

  const allowSignUp =
    nodeEnvironment !== "production" &&
    environment["AUTH_ALLOW_SIGN_UP"] === "true";
  const secureCookies =
    nodeEnvironment === "production" ||
    environment["AUTH_SECURE_COOKIES"] === "true";

  return {
    baseURL: baseURL.toString().replace(/\/$/, ""),
    trustedOrigins: parseTrustedOrigins(
      environment["AUTH_TRUSTED_ORIGINS"],
      baseURL,
    ),
    secret,
    allowSignUp,
    secureCookies,
  };
}
