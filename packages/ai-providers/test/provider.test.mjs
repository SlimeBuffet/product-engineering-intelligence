import assert from "node:assert/strict";
import test from "node:test";

import {
  MockProvider,
  ProviderError,
  ProviderRegistry,
} from "../dist/index.js";

const request = {
  providerId: "mock",
  modelId: "mock-model",
  messages: [{ role: "user", content: "Build a small workspace app." }],
};

test("mock provider exposes a stable descriptor and model catalogue", async () => {
  const provider = new MockProvider();
  const models = await provider.listModels();

  assert.equal(provider.descriptor.providerId, "mock");
  assert.equal(provider.descriptor.adapterType, "mock");
  assert.equal(models.length, 1);
  assert.equal(models[0].modelId, "mock-model");
});

test("mock provider returns the provider-neutral generation result", async () => {
  const provider = new MockProvider({
    responseText: "A deterministic answer.",
  });
  const result = await provider.generate(request);

  assert.equal(result.providerId, "mock");
  assert.equal(result.modelId, "mock-model");
  assert.equal(result.text, "A deterministic answer.");
  assert.equal(result.finishReason, "stop");
  assert.ok(result.requestId.length > 0);
  assert.ok(Number.isFinite(result.latencyMs));
  assert.ok(Number.isFinite(Date.parse(result.completedAt)));
  assert.equal("apiKey" in result, false);
});

test("mock provider enforces the generation output size limit", async () => {
  const provider = new MockProvider({
    responseText: "x".repeat(2_000_001),
  });

  await assert.rejects(
    provider.generate(request),
    (error) =>
      error instanceof ProviderError && error.code === "PROTOCOL_ERROR",
  );
});

test("mock streaming emits text deltas followed by completion metadata", async () => {
  const provider = new MockProvider({
    responseText: "abcdefgh",
    chunkSize: 3,
  });
  const events = [];

  for await (const event of provider.stream(request)) {
    events.push(event);
  }

  assert.deepEqual(
    events
      .filter((event) => event.type === "text_delta")
      .map((event) => event.text),
    ["abc", "def", "gh"],
  );
  assert.equal(events.at(-1).type, "completed");
  assert.equal(events.at(-1).result.text, "abcdefgh");
});

test("provider registry rejects duplicate providers and unknown provider IDs", () => {
  const registry = new ProviderRegistry();
  const provider = new MockProvider();

  registry.register(provider);
  assert.equal(registry.listProviders().length, 1);
  assert.equal(registry.get("mock"), provider);
  assert.throws(() => registry.register(provider), ProviderError);
  assert.throws(
    () => registry.get("missing"),
    (error) => {
      assert.equal(error.code, "INVALID_REQUEST");
      return true;
    },
  );
});

test("provider rejects a request addressed to a different provider", async () => {
  const provider = new MockProvider();

  await assert.rejects(
    provider.generate({ ...request, providerId: "other-provider" }),
    (error) => {
      assert.equal(error.code, "INVALID_REQUEST");
      assert.equal(error.providerId, "mock");
      return true;
    },
  );
});

test("provider rejects malformed requests before executing", async () => {
  const provider = new MockProvider();

  await assert.rejects(
    provider.generate({
      providerId: "mock",
      modelId: "mock-model",
      messages: [],
      extra: "not allowed",
    }),
    (error) =>
      error instanceof ProviderError && error.code === "INVALID_REQUEST",
  );
});

test("provider honours an already-aborted cancellation signal", async () => {
  const provider = new MockProvider();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    provider.generate(request, { signal: controller.signal }),
    (error) => error.code === "CANCELLED" && error.retryable === false,
  );
});
