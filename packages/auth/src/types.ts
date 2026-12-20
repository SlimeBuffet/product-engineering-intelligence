export interface AuthenticationRequest {
  authorizationHeader?: string;
}

export interface AuthenticatedIdentity {
  actorId: string;
  issuer: string;
  subject: string;
  scopes: readonly string[];
  issuedAt: number;
  expiresAt: number;
}

export interface AuthAdapter {
  authenticate(
    request: AuthenticationRequest,
  ): Promise<AuthenticatedIdentity | null>;
}

export interface OidcJwtAuthOptions {
  issuer: string;
  audience: string;
  jwksUrl: string;
  allowedAlgorithms?: readonly ("RS256" | "ES256")[];
  clockToleranceSeconds?: number;
  maxTokenAgeSeconds?: number;
  jwksTimeoutMs?: number;
  jwksCacheMaxAgeMs?: number;
  allowInsecureLoopback?: boolean;
}
