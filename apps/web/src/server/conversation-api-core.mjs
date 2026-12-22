const IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,2048}$/;
const ERROR_CODES = new Set([
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_ERROR",
]);
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

function invalidInput(message) {
  throw new TypeError(message);
}

function assertRecord(value, name) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    invalidInput(`${name} must be an object.`);
  }
}

function assertExactKeys(value, required, optional = [], name = "Input") {
  assertRecord(value, name);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      invalidInput(`${name} contains an unsupported field.`);
  }
  for (const key of required) {
    if (!(key in value)) invalidInput(`${name} is missing a required field.`);
  }
}

function assertIdentifier(value, name) {
  if (typeof value !== "string" || !IDENTIFIER_PATTERN.test(value)) {
    invalidInput(`${name} is invalid.`);
  }
  return value;
}

function assertProjectScope(input, withConversation = false) {
  const required = withConversation
    ? ["workspaceId", "projectId", "conversationId"]
    : ["workspaceId", "projectId"];
  assertExactKeys(input, required, [], "Resource scope");
  return {
    workspaceId: assertIdentifier(input.workspaceId, "workspaceId"),
    projectId: assertIdentifier(input.projectId, "projectId"),
    ...(withConversation
      ? {
          conversationId: assertIdentifier(
            input.conversationId,
            "conversationId",
          ),
        }
      : {}),
  };
}

function validateApiOrigin(apiBaseUrl, environment) {
  let url;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    invalidInput("PEI_API_BASE_URL must be an absolute URL.");
  }

  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    invalidInput("PEI_API_BASE_URL must contain only an origin.");
  }

  const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]).has(
    url.hostname.toLowerCase(),
  );
  if (
    url.protocol !== "https:" &&
    !(environment !== "production" && loopback && url.protocol === "http:")
  ) {
    invalidInput(
      "PEI_API_BASE_URL must use HTTPS; HTTP is allowed only for local development.",
    );
  }
  if (url.protocol !== "https:" && !loopback) {
    invalidInput("HTTP API origins are restricted to loopback.");
  }

  return url.origin;
}

function safeEnvelope(status, code, message, requestId = "web-bff") {
  return {
    schemaVersion: "v1",
    error: { code, message, requestId },
  };
}

function sanitizeErrorEnvelope(value, status) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.schemaVersion !== "v1" ||
    !value.error ||
    typeof value.error !== "object" ||
    Array.isArray(value.error) ||
    !ERROR_CODES.has(value.error.code) ||
    typeof value.error.message !== "string" ||
    typeof value.error.requestId !== "string"
  ) {
    return safeEnvelope(
      status,
      status === 401 ? "UNAUTHENTICATED" : "SERVICE_UNAVAILABLE",
      status === 401
        ? "Authentication is required."
        : "The conversation service returned an invalid error response.",
    );
  }

  const error = {
    code: value.error.code,
    message: value.error.message.slice(0, 500),
    requestId: value.error.requestId.slice(0, 128),
  };
  if (Array.isArray(value.error.issues)) {
    error.issues = value.error.issues.slice(0, 100).flatMap((issue) => {
      if (!issue || typeof issue !== "object" || Array.isArray(issue))
        return [];
      if (typeof issue.path !== "string" || typeof issue.message !== "string") {
        return [];
      }
      return [
        {
          path: issue.path.slice(0, 256),
          message: issue.message.slice(0, 256),
          ...(typeof issue.code === "string"
            ? { code: issue.code.slice(0, 80) }
            : {}),
        },
      ];
    });
  }
  return { schemaVersion: "v1", error };
}

function assertSuccessPayload(value, operation) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.schemaVersion !== "v1"
  ) {
    throw new ConversationApiError(
      502,
      safeEnvelope(
        502,
        "SERVICE_UNAVAILABLE",
        "The conversation service returned an invalid response.",
      ),
    );
  }

  const valid = (() => {
    switch (operation) {
      case "listConversations":
        return Array.isArray(value.conversations);
      case "createConversation":
      case "getConversation":
      case "renameConversation":
        return !!value.conversation && typeof value.conversation === "object";
      case "listMessages":
        return (
          Array.isArray(value.messages) &&
          !!value.pagination &&
          typeof value.pagination.hasMore === "boolean" &&
          (typeof value.pagination.nextCursor === "string" ||
            value.pagination.nextCursor === null)
        );
      case "appendUserMessage":
        return !!value.message && typeof value.message === "object";
      default:
        return false;
    }
  })();

  if (!valid) {
    throw new ConversationApiError(
      502,
      safeEnvelope(
        502,
        "SERVICE_UNAVAILABLE",
        "The conversation service returned an invalid response.",
      ),
    );
  }
  return value;
}

export class ConversationApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? "Conversation API request failed.");
    this.name = "ConversationApiError";
    this.status = status;
    this.body = body;
  }
}

/**
 * Creates a server-side client for the six versioned conversation operations.
 * Access tokens are resolved by the server's session layer and are never accepted
 * from caller-controlled request data.
 *
 * @param {{
 *   apiBaseUrl: string,
 *   getAccessToken: () => Promise<string|null>,
 *   fetchImpl?: typeof fetch,
 *   environment?: string,
 *   timeoutMs?: number
 * }} options
 */
export function createConversationApiClient({
  apiBaseUrl,
  getAccessToken,
  fetchImpl = fetch,
  environment = process.env.NODE_ENV ?? "development",
  timeoutMs = 10_000,
}) {
  const origin = validateApiOrigin(apiBaseUrl, environment);
  if (typeof getAccessToken !== "function") {
    invalidInput("A server-side access-token resolver is required.");
  }
  if (typeof fetchImpl !== "function") {
    invalidInput("A fetch implementation is required.");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) {
    invalidInput("timeoutMs must be between 100 and 30000.");
  }

  const request = async (operation, method, path, { query, body } = {}) => {
    let token;
    try {
      token = await getAccessToken();
    } catch {
      throw new ConversationApiError(
        503,
        safeEnvelope(
          503,
          "SERVICE_UNAVAILABLE",
          "The conversation session is temporarily unavailable.",
        ),
      );
    }
    if (
      typeof token !== "string" ||
      token.length === 0 ||
      token.length > 16_384 ||
      /[\r\n]/.test(token)
    ) {
      return {
        status: 401,
        body: safeEnvelope(
          401,
          "UNAUTHENTICATED",
          "Authentication is required.",
        ),
      };
    }

    const url = new URL(path, origin);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ConversationApiError(
        503,
        safeEnvelope(
          503,
          "SERVICE_UNAVAILABLE",
          "The conversation service is temporarily unavailable.",
        ),
      );
    }

    if (response.status >= 300 && response.status < 400) {
      throw new ConversationApiError(
        502,
        safeEnvelope(
          502,
          "SERVICE_UNAVAILABLE",
          "The conversation service returned an unexpected redirect.",
        ),
      );
    }

    const raw = await response.text().catch(() => "");
    if (Buffer.byteLength(raw, "utf8") > MAX_RESPONSE_BYTES) {
      throw new ConversationApiError(
        502,
        safeEnvelope(
          502,
          "SERVICE_UNAVAILABLE",
          "The conversation service response exceeded the allowed size.",
        ),
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    let payload;
    if (/application\/(?:[a-z0-9.+-]*\+)?json/i.test(contentType)) {
      try {
        payload = JSON.parse(raw);
      } catch {
        payload = undefined;
      }
    }

    if (!response.ok) {
      return {
        status: response.status,
        body: sanitizeErrorEnvelope(payload, response.status),
      };
    }
    return {
      status: response.status,
      body: assertSuccessPayload(payload, operation),
    };
  };

  const projectPath = ({ workspaceId, projectId }) =>
    `/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`;
  const conversationPath = ({ workspaceId, projectId, conversationId }) =>
    `${projectPath({ workspaceId, projectId })}/conversations/${encodeURIComponent(conversationId)}`;

  return Object.freeze({
    listConversations(input) {
      const scope = assertProjectScope(input);
      return request(
        "listConversations",
        "GET",
        `${projectPath(scope)}/conversations`,
      );
    },

    createConversation(input) {
      assertExactKeys(
        input,
        ["workspaceId", "projectId"],
        ["title"],
        "Create conversation input",
      );
      const scope = assertProjectScope({
        workspaceId: input.workspaceId,
        projectId: input.projectId,
      });
      if (
        input.title !== undefined &&
        (typeof input.title !== "string" ||
          input.title.trim().length < 1 ||
          input.title.length > 200)
      ) {
        invalidInput("title must contain 1–200 characters.");
      }
      return request(
        "createConversation",
        "POST",
        `${projectPath(scope)}/conversations`,
        { body: input.title === undefined ? {} : { title: input.title } },
      );
    },

    getConversation(input) {
      const scope = assertProjectScope(input, true);
      return request("getConversation", "GET", conversationPath(scope));
    },

    renameConversation(input) {
      assertExactKeys(
        input,
        ["workspaceId", "projectId", "conversationId", "title"],
        [],
        "Rename conversation input",
      );
      const scope = assertProjectScope(
        {
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          conversationId: input.conversationId,
        },
        true,
      );
      if (
        typeof input.title !== "string" ||
        input.title.trim().length < 1 ||
        input.title.length > 200
      ) {
        invalidInput("title must contain 1–200 characters.");
      }
      return request("renameConversation", "PATCH", conversationPath(scope), {
        body: { title: input.title },
      });
    },

    listMessages(input) {
      assertExactKeys(
        input,
        ["workspaceId", "projectId", "conversationId"],
        ["limit", "before"],
        "List messages input",
      );
      const scope = assertProjectScope(
        {
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          conversationId: input.conversationId,
        },
        true,
      );
      const limit = input.limit ?? 50;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        invalidInput("limit must be an integer from 1 to 100.");
      }
      if (
        input.before !== undefined &&
        (typeof input.before !== "string" || !CURSOR_PATTERN.test(input.before))
      ) {
        invalidInput("before cursor is invalid.");
      }
      return request(
        "listMessages",
        "GET",
        `${conversationPath(scope)}/messages`,
        { query: { limit, before: input.before } },
      );
    },

    appendUserMessage(input) {
      assertExactKeys(
        input,
        ["workspaceId", "projectId", "conversationId", "content"],
        ["clientMessageId"],
        "Append message input",
      );
      const scope = assertProjectScope(
        {
          workspaceId: input.workspaceId,
          projectId: input.projectId,
          conversationId: input.conversationId,
        },
        true,
      );
      if (
        typeof input.content !== "string" ||
        input.content.trim().length < 1 ||
        input.content.length > 40_000
      ) {
        invalidInput("content must contain 1–40000 characters.");
      }
      if (input.clientMessageId !== undefined) {
        assertIdentifier(input.clientMessageId, "clientMessageId");
      }
      return request(
        "appendUserMessage",
        "POST",
        `${conversationPath(scope)}/messages`,
        {
          body: {
            content: input.content,
            ...(input.clientMessageId === undefined
              ? {}
              : { clientMessageId: input.clientMessageId }),
          },
        },
      );
    },
  });
}
