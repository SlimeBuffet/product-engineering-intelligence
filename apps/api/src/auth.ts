import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import {
  betterAuth,
  type BetterAuthOptions,
} from "better-auth";

import type { AppDatabase } from "@pei/database";
import { authSchemaTables } from "@pei/database";

import type { AuthConfig } from "./auth-config.js";

export function createAuth(
  database: AppDatabase,
  config: AuthConfig,
) {
  const options = {
    appName: "Product Engineering Intelligence",
    baseURL: config.baseURL,
    basePath: "/api/auth",
    secret: config.secret,
    trustedOrigins: config.trustedOrigins,
    database: drizzleAdapter(database, {
      provider: "pg",
      schemaName: "auth",
      schema: authSchemaTables,
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !config.allowSignUp,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/email": {
          window: 60,
          max: 5,
        },
        "/sign-up/email": {
          window: 60 * 60,
          max: 5,
        },
      },
    },
    advanced: {
      useSecureCookies: config.secureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: config.secureCookies,
        sameSite: "lax",
      },
      disableCSRFCheck: false,
      disableOriginCheck: false,
      database: {
        validateSchema: true,
      },
    },
  } satisfies BetterAuthOptions;

  return betterAuth(options);
}

export type AuthInstance = ReturnType<typeof createAuth>;
