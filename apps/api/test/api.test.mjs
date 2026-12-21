import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { buildApp, LOGGER_REDACT_PATHS } from "../dist/app.js";
import { loadConfig } from "../dist/config.js";
import { registerShutdownHandlers } from "../dist/server.js";

test("liveness is independent of dependency readiness and returns a request ID", async (t) => {
  const app = buildApp({
    environment: "test",
    readinessChecks: [
      {
        name: "database",
        check: () => {
          throw new Error("database unavailable");
        },
      },
    ],
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/health/live",
    headers: { "x-request-id": "caller-supplied-id" },
  });
  const body = response.json();

  assert.equal(response.statusCode, 200);
  assert.equal(body.status, "live");
  assert.equal(body.requestId, response.headers["x-request-id"]);
  assert.match(body.requestId, /^[0-9a-f-]{36}$/i);
  assert.notEqual(body.requestId, "caller-supplied-id");
  assert.equal(typeof body.uptimeSeconds, "number");
});

test("readiness returns 200 when all checks pass", async (t) => {
  const app = buildApp({
    environment: "test",
    readinessChecks: [
      { name: "database", check: () => undefined },
      { name: "agentGateway", check: async () => undefined },
    ],
  });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/health/ready" });
  const body = response.json();

  assert.equal(response.statusCode, 200);
  assert.equal(body.status, "ready");
  assert.deepEqual(body.checks, {
    database: "ready",
    agentGateway: "ready",
  });
  assert.equal(body.requestId, response.headers["x-request-id"]);
});

test("readiness returns 503 without leaking dependency error details", async (t) => {
  const app = buildApp({
    environment: "test",
    readinessChecks: [
      {
        name: "database",
        check: () => {
          throw new Error("***");
        },
      },
    ],
  });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/health/ready" });
  const body = response.json();

  assert.equal(response.statusCode, 503);
  assert.equal(body.status, "not_ready");
  assert.deepEqual(body.checks, { database: "unavailable" });
  assert.equal(JSON.stringify(body).includes("secret-value"), false);
});

test("unknown routes return the versioned error envelope without stack traces", async (t) => {
  const app = buildApp({ environment: "test" });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/does-not-exist" });
  const body = response.json();

  assert.equal(response.statusCode, 404);
  assert.equal(body.schemaVersion, "v1");
  assert.equal(body.error.code, "NOT_FOUND");
  assert.equal(body.error.requestId, response.headers["x-request-id"]);
  assert.equal("stack" in body, false);
  assert.equal("stack" in body.error, false);
});


test("unclassified client errors retain a safe client-error envelope", async (t) => {
  const app = buildApp({ environment: "test" });
  app.get("/__test/unprocessable", async () => {
    const error = new Error("private validation details must not leak");
    Object.assign(error, { statusCode: 422 });
    throw error;
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/__test/unprocessable",
  });
  const body = response.json();

  assert.equal(response.statusCode, 422);
  assert.equal(body.schemaVersion, "v1");
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.equal(body.error.message, "The request could not be processed.");
  assert.equal(
    JSON.stringify(body).includes("private validation details"),
    false,
  );
  assert.equal("stack" in body.error, false);
});

test("internal errors return a generic envelope without leaking messages or stacks", async (t) => {
  const app = buildApp({ environment: "test" });
  app.get("/__test/failure", async () => {
    throw new Error("private-token=must-not-leak");
  });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/__test/failure" });
  const body = response.json();

  assert.equal(response.statusCode, 500);
  assert.equal(body.schemaVersion, "v1");
  assert.equal(body.error.code, "INTERNAL_ERROR");
  assert.equal(body.error.message, "An unexpected server error occurred.");
  assert.equal(JSON.stringify(body).includes("private-token"), false);
  assert.equal("stack" in body.error, false);
});

test("OpenAPI JSON documents the health routes", async (t) => {
  const app = buildApp({ environment: "test" });
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/openapi.json" });
  const document = response.json();

  assert.equal(response.statusCode, 200);
  assert.equal(document.info.title, "Product Engineering Intelligence API");
  assert.ok(document.paths["/health/live"]);
  assert.ok(document.paths["/health/ready"]);
});

test("server configuration validates environment and port", () => {
  assert.deepEqual(
    loadConfig({ NODE_ENV: "test", HOST: "0.0.0.0", PORT: "4000" }),
    {
      environment: "test",
      host: "0.0.0.0",
      port: 4000,
      metricsEnabled: true,
    },
  );
  assert.throws(() => loadConfig({ PORT: "0" }), /PORT must be an integer/);
  assert.throws(
    () => loadConfig({ PORT: "not-a-port" }),
    /PORT must be an integer/,
  );
  assert.throws(() => loadConfig({ NODE_ENV: "staging" }), /NODE_ENV must be/);
  assert.equal(loadConfig({ METRICS_ENABLED: "false" }).metricsEnabled, false);
  assert.throws(
    () => loadConfig({ METRICS_ENABLED: "yes" }),
    /METRICS_ENABLED must be true or false/,
  );
});

test("logger redaction covers credentials and secret-bearing request fields", () => {
  assert.ok(LOGGER_REDACT_PATHS.includes("req.headers.authorization"));
  assert.ok(LOGGER_REDACT_PATHS.includes("req.headers.cookie"));
  assert.ok(LOGGER_REDACT_PATHS.includes("req.headers['x-api-key']"));
  assert.ok(LOGGER_REDACT_PATHS.includes("req.body.password"));
  assert.ok(LOGGER_REDACT_PATHS.includes("req.body.secret"));
});

test("SIGTERM performs graceful Fastify close exactly once", async () => {
  const app = buildApp({ environment: "test" });
  const processSource = new EventEmitter();
  processSource.exitCode = 0;

  let closed = 0;
  let notifyClosed;
  const closedPromise = new Promise((resolve) => {
    notifyClosed = resolve;
  });

  app.addHook("onClose", async () => {
    closed += 1;
    notifyClosed();
  });

  const removeHandlers = registerShutdownHandlers(app, processSource);
  processSource.emit("SIGTERM");
  processSource.emit("SIGINT");

  await closedPromise;
  removeHandlers();

  assert.equal(closed, 1);
  assert.equal(processSource.exitCode, 0);
});
