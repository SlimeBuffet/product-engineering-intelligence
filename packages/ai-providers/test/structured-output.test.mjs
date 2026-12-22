import assert from "node:assert/strict";
import test from "node:test";

import Type from "typebox";

import {
  generateStructuredOutput,
  StructuredOutputError,
} from "../dist/index.js";

const OutputSchema = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: 100 }),
    status: Type.Union([Type.Literal("draft"), Type.Literal("ready")]),
    priority: Type.Integer({ minimum: 1, maximum: 5 }),
  },
  { additionalProperties: false },
);

function generation(text, requestId = "request-1") {
  return {
    requestId,
    providerId: "mock",
    modelId: "mock-model",
    text,
    finishReason: "stop",
    latencyMs: 3,
    completedAt: "2026-12-21T00:00:00.000Z",
    usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
  };
}

test("parses and validates a structured model response with schema version metadata", async () => {
  const result = await generateStructuredOutput({
    schema: OutputSchema,
    schemaVersion: "prd.v1",
    generate: async () =>
      generation(
        JSON.stringify({
          title: "Workspace shell",
          status: "ready",
          priority: 3,
        }),
      ),
  });

  assert.deepEqual(result.value, {
    title: "Workspace shell",
    status: "ready",
    priority: 3,
  });
  assert.equal(result.schemaVersion, "prd.v1");
  assert.equal(result.attemptCount, 1);
  assert.deepEqual(
    result.generations.map((item) => item.requestId),
    ["request-1"],
  );
  assert.equal("text" in result, false);
  assert.equal("rawOutput" in result, false);
});

test("rejects malformed JSON and provides a bounded repair attempt", async () => {
  const contexts = [];
  const result = await generateStructuredOutput({
    schema: OutputSchema,
    schemaVersion: "prd.v1",
    maxAttempts: 2,
    generate: async (context) => {
      contexts.push(context);
      return context.attempt === 1
        ? generation('{"title":', "request-1")
        : generation(
            JSON.stringify({
              title: "Repaired output",
              status: "draft",
              priority: 2,
            }),
            "request-2",
          );
    },
  });

  assert.equal(result.attemptCount, 2);
  assert.equal(contexts[0].attempt, 1);
  assert.equal(contexts[1].attempt, 2);
  assert.equal(contexts[1].previousOutput, '{"title":');
  assert.equal(contexts[1].previousIssues[0].code, "INVALID_JSON");
  assert.equal(result.generations.length, 2);
});

test("rejects missing fields and invalid enum values without coercing model output", async () => {
  let rejectedError;
  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 1,
      generate: async () =>
        generation(
          JSON.stringify({
            title: "Unsupported status",
            status: "published",
            priority: "3",
          }),
        ),
    }),
    (error) => {
      rejectedError = error;
      return error instanceof StructuredOutputError;
    },
  );

  assert.equal(rejectedError.code, "RETRY_EXHAUSTED");
  assert.equal(rejectedError.attempts, 1);
  assert.equal(rejectedError.schemaVersion, "prd.v1");
  assert.ok(
    rejectedError.issues.some((issue) => issue.path.includes("status")),
  );
  assert.ok(
    rejectedError.issues.some((issue) => issue.path.includes("priority")),
  );
  assert.equal(
    JSON.stringify(rejectedError).includes("Unsupported status"),
    false,
  );
});

test("rejects oversized output before parsing or retrying", async () => {
  let calls = 0;
  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 3,
      maxOutputCharacters: 20,
      generate: async () => {
        calls += 1;
        return generation("x".repeat(21));
      },
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.equal(error.code, "OUTPUT_TOO_LARGE");
      assert.equal(error.attempts, 1);
      assert.equal(error.message.includes("x".repeat(21)), false);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test("does not silently strip markdown fences or coerce JSON scalar types", async () => {
  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 1,
      generate: async () =>
        generation(
          ' ```json\n{"title":"A","status":"draft","priority":1}\n``` ',
        ),
    }),
    (error) =>
      error instanceof StructuredOutputError &&
      error.code === "RETRY_EXHAUSTED" &&
      error.issues[0].code === "INVALID_JSON",
  );

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 1,
      generate: async () =>
        generation(
          JSON.stringify({
            title: "No coercion",
            status: "draft",
            priority: "1",
          }),
        ),
    }),
    StructuredOutputError,
  );
});

test("enforces maximum attempts and validates option bounds before generation", async () => {
  let calls = 0;
  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 4,
      generate: async () => {
        calls += 1;
        return generation("{}");
      },
    }),
    /maxAttempts must be an integer between 1 and 3/,
  );
  assert.equal(calls, 0);

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxOutputCharacters: 2_000_001,
      generate: async () => generation("{}"),
    }),
    /maxOutputCharacters must be an integer between 1 and 2000000/,
  );
});

test("cancellation stops before another provider generation", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      signal: controller.signal,
      generate: async () => {
        calls += 1;
        return generation("{}");
      },
    }),
    (error) =>
      error instanceof StructuredOutputError && error.code === "CANCELLED",
  );
  assert.equal(calls, 0);
});

test("counts an in-flight generation when cancellation arrives before it resolves", async () => {
  const controller = new AbortController();
  let calls = 0;

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      signal: controller.signal,
      generate: async () => {
        calls += 1;
        controller.abort();
        return generation(
          JSON.stringify({
            title: "Completed after cancellation",
            status: "ready",
            priority: 2,
          }),
        );
      },
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.equal(error.code, "CANCELLED");
      assert.equal(error.attempts, 1);
      assert.deepEqual(error.issues, []);
      return true;
    },
  );

  assert.equal(calls, 1);
});

test("normalizes provider rejection caused by an in-flight abort", async () => {
  const controller = new AbortController();
  let calls = 0;

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      signal: controller.signal,
      generate: async () => {
        calls += 1;
        controller.abort();
        throw new Error("provider request aborted");
      },
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.equal(error.code, "CANCELLED");
      assert.equal(error.attempts, 1);
      assert.equal(error.message.includes("provider request aborted"), false);
      return true;
    },
  );

  assert.equal(calls, 1);
});

test("propagates provider errors instead of silently retrying transport failures", async () => {
  let calls = 0;
  const providerFailure = new Error("provider unavailable");

  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 3,
      generate: async () => {
        calls += 1;
        throw providerFailure;
      },
    }),
    (error) => error === providerFailure,
  );
  assert.equal(calls, 1);
});

test("reports missing required and unexpected properties with precise paths", async () => {
  await assert.rejects(
    generateStructuredOutput({
      schema: OutputSchema,
      schemaVersion: "prd.v1",
      maxAttempts: 1,
      generate: async () =>
        generation(
          JSON.stringify({
            title: "Incomplete",
            status: "draft",
            unexpected: true,
            anotherUnexpected: true,
          }),
        ),
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.ok(error.issues.some((issue) => issue.path === "/priority"));
      assert.ok(error.issues.some((issue) => issue.path === "/unexpected"));
      assert.ok(
        error.issues.some((issue) => issue.path === "/anotherUnexpected"),
      );
      assert.ok(error.issues.every((issue) => issue.code.length > 0));
      return true;
    },
  );
});
