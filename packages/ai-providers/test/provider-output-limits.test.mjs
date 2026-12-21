import assert from "node:assert/strict";
import test from "node:test";

import {
  OpenAiCompatibleProvider,
  ProviderError,
} from "../dist/index.js";

const MAX_GENERATION_TEXT_CHARACTERS = 2_000_000;

function provider(fetcher) {
  return new OpenAiCompatibleProvider({
    baseUrl: "http://127.0.0.1:8000/v1",
    apiKey: "test",
    fetcher,
  });
}

function request() {
  return {
    providerId: "openai-compatible",
    modelId: "test-model",
    messages: [{ role: "user", content: "Generate a response." }],
  };
}

test("accepts the maximum generation text size and rejects larger JSON responses", async () => {
  let responseText = "x".repeat(MAX_GENERATION_TEXT_CHARACTERS);
  const fetcher = async () =>
    new Response(
      JSON.stringify({
        id: "bounded-response",
        model: "test-model",
        choices: [
          {
            message: { role: "assistant", content: responseText },
            finish_reason: "stop",
          },
        ],
      }),
      { headers: { "content-type": "application/json" } },
    );
  const adapter = provider(fetcher);

  const result = await adapter.generate(request());
  assert.equal(result.text.length, MAX_GENERATION_TEXT_CHARACTERS);

  responseText += "x";
  await assert.rejects(
    adapter.generate(request()),
    (error) =>
      error instanceof ProviderError &&
      error.code === "PROTOCOL_ERROR" &&
      error.message.includes("maximum output size"),
  );
});

test("rejects oversized SSE output before emitting a completion event", async () => {
  const firstChunk = "a".repeat(1_000_000);
  const secondChunk = "b".repeat(1_000_001);
  const frames = [
    {
      choices: [{ delta: { content: firstChunk } }],
    },
    {
      choices: [{ delta: { content: secondChunk } }],
    },
  ];
  const streamBody = [
    ...frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`),
    "data: [DONE]\n\n",
  ].join("");

  const fetcher = async () =>
    new Response(streamBody, {
      headers: { "content-type": "text/event-stream" },
    });
  const adapter = provider(fetcher);
  const events = [];

  await assert.rejects(
    async () => {
      for await (const event of adapter.stream(request())) {
        events.push(event);
      }
    },
    (error) =>
      error instanceof ProviderError &&
      error.code === "PROTOCOL_ERROR" &&
      error.message.includes("maximum output size"),
  );

  assert.equal(events.length, 1);
  assert.equal(events[0].type, "text_delta");
  assert.equal(events[0].text.length, firstChunk.length);
  assert.equal(events.some((event) => event.type === "completed"), false);
});
