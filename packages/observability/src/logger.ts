import { context, trace } from "@opentelemetry/api";

export const LOGGER_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['set-cookie']",
  "req.headers['proxy-authorization']",
  "req.headers['x-api-key']",
  "req.headers['x-auth-token']",
  "req.body.password",
  "req.body.passphrase",
  "req.body.secret",
  "req.body.token",
  "req.body.apiKey",
  "req.body.accessToken",
  "req.body.refreshToken",
  "req.body.idToken",
  "req.body.clientSecret",
  "req.body.credentials.*",
  "req.body.prompt",
  "req.body.messages",
  "req.body.input",
  "req.body.instructions",
  "req.body.code",
  "req.body.content",
  "req.body.diff",
  "req.body.repositoryContent",
  "authorization",
  "cookie",
  "password",
  "passphrase",
  "secret",
  "token",
  "apiKey",
  "accessToken",
  "refreshToken",
  "clientSecret",
  "privateKey",
  "prompt",
  "messages",
  "input",
  "instructions",
  "code",
  "content",
  "diff",
  "repositoryContent",
] as const;

export interface TraceCorrelation {
  traceId: string;
  spanId: string;
}

export interface StructuredLoggerOptions {
  level: string;
  redact: {
    paths: string[];
    censor: string;
  };
  mixin: () => Record<string, string>;
  stream?: {
    write(chunk: string): void;
  };
}

export function getActiveTraceContext(): TraceCorrelation | undefined {
  const spanContext = trace.getSpan(context.active())?.spanContext();
  if (
    !spanContext ||
    spanContext.traceId === "00000000000000000000000000000000" ||
    spanContext.spanId === "0000000000000000"
  ) {
    return undefined;
  }

  return {
    traceId: spanContext.traceId,
    spanId: spanContext.spanId,
  };
}

export function setActiveSpanAttribute(name: string, value: string): void {
  if (name.trim()) {
    trace.getSpan(context.active())?.setAttribute(name, value);
  }
}

export function createStructuredLoggerOptions(
  level = "info",
  stream?: StructuredLoggerOptions["stream"],
): StructuredLoggerOptions {
  return {
    level,
    redact: {
      paths: [...LOGGER_REDACT_PATHS],
      censor: "[REDACTED]",
    },
    mixin: () => {
      const active = getActiveTraceContext();
      return active
        ? { traceId: active.traceId, spanId: active.spanId }
        : {};
    },
    ...(stream ? { stream } : {}),
  };
}
