import assert from "node:assert/strict";
import test from "node:test";

import { OutboxRelay } from "../dist/index.js";

function envelope(messageId) {
  return {
    schemaVersion: "v1",
    messageId,
    event: {
      schemaVersion: "v1",
      eventId: `evt_${messageId}`,
      eventType: "project.created",
      occurredAt: "2026-12-20T05:00:00.000Z",
      workspace: { workspaceId: "ws_1" },
      project: { workspaceId: "ws_1", projectId: "prj_1" },
      aggregateType: "project",
      aggregateId: "prj_1",
      correlationId: `cor_${messageId}`,
      payload: { workspaceId: "ws_1", projectId: "prj_1" },
    },
    enqueuedAt: "2026-12-20T05:00:00.000Z",
    attempt: 0,
  };
}

function lease(messageId, attempt = 1) {
  return {
    messageId,
    claimToken: `claim_${messageId}`,
    attempt,
    leaseExpiresAt: new Date("2026-12-20T05:01:00.000Z"),
    envelope: envelope(messageId),
  };
}

test("publishes outbox messages and acknowledges only the current claim", async () => {
  const calls = [];
  const claimed = [lease("one"), lease("two")];
  const store = {
    claimAvailableMessages: async (options) => {
      calls.push({ type: "claim", options });
      return claimed;
    },
    markPublished: async (messageId, claimToken, publishedAt) => {
      calls.push({ type: "published", messageId, claimToken, publishedAt });
      return messageId === "one";
    },
    scheduleRetry: async (options) => {
      calls.push({ type: "retry", options });
      return true;
    },
  };
  const publisher = {
    publish: async (message) => {
      calls.push({ type: "publish", messageId: message.messageId });
    },
  };
  const relay = new OutboxRelay(store, publisher, {
    now: () => new Date("2026-12-20T05:00:00.000Z"),
    batchSize: 10,
  });

  const result = await relay.runOnce();

  assert.deepEqual(result, {
    claimed: 2,
    published: 1,
    retried: 0,
    deadLettered: 0,
    staleClaims: 1,
  });
  assert.equal(calls[0].type, "claim");
  assert.equal(calls[0].options.limit, 10);
  assert.deepEqual(
    calls
      .filter((call) => call.type === "publish")
      .map((call) => call.messageId),
    ["one", "two"],
  );
});

test("uses bounded exponential retry and dead-letters after the attempt limit", async () => {
  const schedules = [];
  const store = {
    claimAvailableMessages: async () => [lease("retry", 2), lease("dead", 3)],
    markPublished: async () => false,
    scheduleRetry: async (options) => {
      schedules.push(options);
      return true;
    },
  };
  const publisher = {
    publish: async () => {
      throw new Error("raw upstream response secret must not be persisted");
    },
  };
  const relay = new OutboxRelay(store, publisher, {
    now: () => new Date("2026-12-20T05:00:00.000Z"),
    maxAttempts: 3,
    baseBackoffMs: 1_000,
    maxBackoffMs: 5_000,
  });

  const result = await relay.runOnce();

  assert.deepEqual(result, {
    claimed: 2,
    published: 0,
    retried: 1,
    deadLettered: 1,
    staleClaims: 0,
  });
  assert.equal(schedules[0].messageId, "retry");
  assert.equal(schedules[0].deadLetter, false);
  assert.equal(
    schedules[0].availableAt.toISOString(),
    "2026-12-20T05:00:02.000Z",
  );
  assert.equal(schedules[0].errorCode, "Error");
  assert.equal(schedules[1].messageId, "dead");
  assert.equal(schedules[1].deadLetter, true);
  assert.equal(
    schedules[1].availableAt.toISOString(),
    "2026-12-20T05:00:04.000Z",
  );
  assert.equal(
    schedules.some((entry) =>
      JSON.stringify(entry).includes("raw upstream response secret"),
    ),
    false,
  );
});

test("caps exponential delay at the configured maximum", async () => {
  let scheduled;
  const store = {
    claimAvailableMessages: async () => [lease("capped", 20)],
    markPublished: async () => false,
    scheduleRetry: async (options) => {
      scheduled = options;
      return true;
    },
  };
  const relay = new OutboxRelay(
    store,
    {
      publish: async () => {
        throw new Error("retry");
      },
    },
    {
      now: () => new Date("2026-12-20T05:00:00.000Z"),
      maxAttempts: 25,
      baseBackoffMs: 1_000,
      maxBackoffMs: 5_000,
    },
  );

  await relay.runOnce();
  assert.equal(scheduled.availableAt.toISOString(), "2026-12-20T05:00:05.000Z");
});

test("validates relay limits", () => {
  const store = {
    claimAvailableMessages: async () => [],
    markPublished: async () => true,
    scheduleRetry: async () => true,
  };
  const publisher = { publish: async () => undefined };

  assert.throws(
    () => new OutboxRelay(store, publisher, { batchSize: 0 }),
    /batchSize/,
  );
  assert.throws(
    () => new OutboxRelay(store, publisher, { maxAttempts: 0 }),
    /maxAttempts/,
  );
});
