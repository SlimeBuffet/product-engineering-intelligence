export class AuthenticationUnavailableError extends Error {
  readonly statusCode = 503;
  readonly code = "SERVICE_UNAVAILABLE";

  constructor() {
    super("The authentication service is temporarily unavailable.");
    this.name = "AuthenticationUnavailableError";
  }
}
