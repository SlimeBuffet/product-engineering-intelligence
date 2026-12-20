import assert from "node:assert/strict";
import test from "node:test";

import {
  AgentResultEnvelopeSchema,
  ApiErrorEnvelopeSchema,
  ContractValidationError,
  DomainEventEnvelopeSchema,
  PaginationQuerySchema,
  UtcTimestampSchema,
  parseContract,
} from "../dist/index.js";

const timestamp = "2026-12-20T05:00:00.000Z";

test("accepts valid versioned API error envelopes", () => {
  const value = parseContract(ApiErrorEnvelopeSchema, {
    schemaVersion: "v1",
    error: {
      code: "VALIDATION_ERROR",
      message: "The request is invalid.",
      requestId: "req_01",
      issues: [{ path: "/name", message: "Expected a non-empty value." }],
    },
  });

  assert.equal(value.error.code, "VALIDATION_ERROR");
  assert.equal(value.schemaVersion, "v1");
});

test("rejects unknown fields at the API boundary", () => {
  assert.throws(
    () =>
      parseContract(PaginationQuerySchema, {
        limit: 25,
        cursor: "next",
        internalDebug: true,
      }),
    ContractValidationError,
  );
});

test("rejects invalid pagination bounds and types", () => {
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: 0 }),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: "25" }),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(PaginationQuerySchema, { limit: 101 }),
    ContractValidationError,
  );
});

test("rejects malformed and impossible UTC timestamps", () => {
  assert.equal(parseContract(UtcTimestampSchema, timestamp), timestamp);
  assert.throws(
    () => parseContract(UtcTimestampSchema, "yesterday"),
    ContractValidationError,
  );
  assert.throws(
    () => parseContract(UtcTimestampSchema, "2026-02-31T05:00:00.000Z"),
    ContractValidationError,
  );
});

test("accepts a valid project event envelope", () => {
  const value = parseContract(DomainEventEnvelopeSchema, {
    schemaVersion: "v1",
    eventId: "evt_01",
    eventType: "project.created",
    occurredAt: timestamp,
    workspace: { workspaceId: "ws_01" },
    project: { workspaceId: "ws_01", projectId: "prj_01" },
    aggregateType: "project",
    aggregateId: "prj_01",
    correlationId: "corr_01",
    payload: { name: "Example project" },
  });

  assert.equal(value.eventType, "project.created");
});

test("rejects a project ref whose workspace scope is incomplete", () => {
  assert.throws(
    () =>
      parseContract(DomainEventEnvelopeSchema, {
        schemaVersion: "v1",
        eventId: "evt_01",
        eventType: "project.created",
        occurredAt: timestamp,
        workspace: { workspaceId: "ws_01" },
        project: { projectId: "prj_01" },
        aggregateType: "project",
        aggregateId: "prj_01",
        correlationId: "corr_01",
        payload: {},
      }),
    ContractValidationError,
  );
});

test("accepts a normalized agent result without vendor SDK fields", () => {
  const value = parseContract(AgentResultEnvelopeSchema, {
    schemaVersion: "v1",
    taskId: "task_01",
    attempt: 1,
    status: "completed",
    summary: "Implemented the requested change.",
    completedAt: timestamp,
    artifacts: [],
    evidence: [
      {
        kind: "test",
        uri: "artifact://runs/run_01/test-report",
      },
    ],
    provider: {
      providerId: "provider.example",
      modelId: "model.example",
    },
    usage: {
      inputTokens: 1200,
      outputTokens: 350,
      estimatedCostMicros: 42,
    },
  });

  assert.equal(value.status, "completed");
  assert.equal(value.provider.providerId, "provider.example");
});

test("rejects an unrecognized agent execution status", () => {
  assert.throws(
    () =>
      parseContract(AgentResultEnvelopeSchema, {
        schemaVersion: "v1",
        taskId: "task_01",
        attempt: 1,
        status: "success",
        summary: "Done.",
        completedAt: timestamp,
        artifacts: [],
        evidence: [],
        provider: { providerId: "p", modelId: "m" },
      }),
    ContractValidationError,
  );
});
2026-12-20T06:13:18.4369130Z
