import assert from "node:assert/strict";
import test from "node:test";

import Type from "typebox";

import {
  generateStructuredOutput,
  StructuredOutputError,
} from "../dist/index.js";

function generation(text) {
  return {
    requestId: "request-limits",
    providerId: "mock",
    modelId: "mock-model",
    text,
    finishReason: "stop",
    latencyMs: 1,
    completedAt: "2026-12-21T00:00:00.000Z",
  };
}

test("caps normalized issues for missing required properties", async () => {
  const properties = {};

  for (let index = 0; index < 75; index += 1) {
    properties[`required-${index}`] = Type.String();
  }

  await assert.rejects(
    generateStructuredOutput({
      schema: Type.Object(properties),
      schemaVersion: "limits.required.v1",
      maxAttempts: 1,
      generate: async () => generation("{}"),
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.equal(error.issues.length, 50);
      assert.equal(error.issues[0].path, "/required-0");
      assert.equal(error.issues[49].path, "/required-49");
      return true;
    },
  );
});

test("caps normalized issues for rejected additional properties", async () => {
  const properties = {};

  for (let index = 0; index < 75; index += 1) {
    properties[`extra-${index}`] = true;
  }

  await assert.rejects(
    generateStructuredOutput({
      schema: Type.Object({}, { additionalProperties: false }),
      schemaVersion: "limits.additional.v1",
      maxAttempts: 1,
      generate: async () => generation(JSON.stringify(properties)),
    }),
    (error) => {
      assert.ok(error instanceof StructuredOutputError);
      assert.equal(error.issues.length, 50);
      assert.equal(error.issues[0].path, "/extra-0");
      assert.equal(error.issues[49].path, "/extra-49");
      return true;
    },
  );
});
