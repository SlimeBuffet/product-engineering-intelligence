import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import Value from "typebox/value";

import {
  GenerationResultSchema,
  OpenAiCompatibleProvider,
  ProviderError,
  createOpenAiCompatibleProviderFromEnvironment,
} from "../dist/index.js";

async function withServer(handler, run) {
  const server = createServer((request, response) => {
    void handler(request, response);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}

function provider(baseUrl, options = {}) {
  return new OpenAiCompatibleProvider({
    baseUrl,
    apiKey: "test-secret-not-for-logs",
    ...options,
  });
}

test("lists models through the configured endpoint and allowlist", async () => {
  await withServer(
    async (request, response) => {
      assert.equal(request.url, "/v1/models");
      assert.equal(
        request.headers.authorization,
        "Bearer test-secret-not-for-logs",
      );
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          data: [{ id: "model-a" }, { id: "model-b" }],
        }),
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl, {
        modelAllowlist: ["model-b"],
      });
      const models = await adapter.listModels();

      assert.deepEqual(
        models.map((model) => model.modelId),
        ["model-b"],
      );
      assert.equal(models[0].providerId, "openai-compatible");
    },
  );
});

test("filters invalid model IDs and normalizes oversized or empty display names", async () => {
  await withServer(
    async (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          data: [
            { id: "model-a", name: "Model A" },
            { id: "", name: "Empty ID" },
            { id: "x".repeat(161), name: "Oversized ID" },
            { id: "model-long-name", name: "n".repeat(201) },
            { id: "model-empty-name", name: "" },
            { id: "model-valid-name", name: "Valid Name" },
          ],
        }),
      );
    },
    async (baseUrl) => {
      const models = await provider(baseUrl).listModels();

      assert.deepEqual(
        models.map((model) => ({
          modelId: model.modelId,
          displayName: model.displayName,
        })),
        [
          { modelId: "model-a", displayName: "Model A" },
          { modelId: "model-long-name", displayName: "model-long-name" },
          { modelId: "model-empty-name", displayName: "model-empty-name" },
          { modelId: "model-valid-name", displayName: "Valid Name" },
        ],
      );
      assert.ok(models.every((model) => model.modelId.length <= 160));
      assert.ok(
        models.every((model) => (model.displayName?.length ?? 0) <= 200),
      );
    },
  );
});

test("generates text, records token usage, and forwards structured-output options", async () => {
  await withServer(
    async (request, response) => {
      assert.equal(request.method, "POST");
      assert.equal(request.url, "/v1/chat/completions");
      const body = await readJson(request);

      assert.equal(body.model, "test-model");
      assert.equal(body.max_tokens, 128);
      assert.deepEqual(body.response_format, { type: "json_object" });
      assert.equal(body.stream, false);

      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: "chatcmpl_test",
          model: "test-model",
          choices: [
            {
              message: { role: "assistant", content: '{"ok":true}' },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: 11,
            completion_tokens: 7,
            total_tokens: 18,
          },
        }),
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const result = await adapter.generate({
        requestId: "req_test",
        providerId: "openai-compatible",
        modelId: "test-model",
        messages: [{ role: "user", content: "Return JSON." }],
        maxOutputTokens: 128,
        responseFormat: { type: "json_object" },
      });

      assert.equal(result.requestId, "req_test");
      assert.equal(result.text, '{"ok":true}');
      assert.deepEqual(result.usage, {
        inputTokens: 11,
        outputTokens: 7,
        totalTokens: 18,
      });
      assert.equal(result.providerId, "openai-compatible");
    },
  );
});

test("bounds untrusted completion metadata for JSON and SSE responses", async () => {
  await withServer(
    async (request, response) => {
      const body = await readJson(request);
      if (body.stream) {
        response.writeHead(200, {
          "content-type": "text/event-stream",
          connection: "close",
          "cache-control": "no-cache",
        });
        response.write(
          `data: ${JSON.stringify({
            id: "r".repeat(129),
            choices: [{ delta: { content: "stream" } }],
          })}\n\n`,
        );
        response.write(
          `data: ${JSON.stringify({
            choices: [{ delta: {}, finish_reason: "f".repeat(101) }],
          })}\n\n`,
        );
        response.end("data: [DONE]\n\n");
        return;
      }

      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          id: "r".repeat(129),
          model: "m".repeat(161),
          choices: [
            {
              message: { role: "assistant", content: "json" },
              finish_reason: "f".repeat(101),
            },
          ],
        }),
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const request = {
        providerId: "openai-compatible",
        modelId: "test-model",
        messages: [{ role: "user", content: "Return a short response." }],
      };

      const generated = await adapter.generate(request);
      assert.equal(generated.modelId, "test-model");
      assert.equal(generated.finishReason, "stop");
      assert.match(generated.requestId, /^[0-9a-f-]{36}$/);
      assert.equal(Value.Check(GenerationResultSchema, generated), true);

      const events = [];
      for await (const event of adapter.stream(request)) {
        events.push(event);
      }
      const completed = events.at(-1);
      assert.equal(completed.type, "completed");
      assert.equal(completed.result.modelId, "test-model");
      assert.equal(completed.result.finishReason, "stop");
      assert.match(completed.result.requestId, /^[0-9a-f-]{36}$/);
      assert.equal(Value.Check(GenerationResultSchema, completed.result), true);
    },
  );
});

test("parses server-sent events and emits a normalized completion", async () => {
  await withServer(
    async (_request, response) => {
      response.writeHead(200, {
        "content-type": "text/event-stream",
        connection: "close",
        "cache-control": "no-cache",
      });
      response.write(
        'data: {"id":"stream_test","choices":[{"delta":{"content":"Hello "}}]}\n\n',
      );
      response.write(
        'data: {"choices":[{"delta":{"content":"world"},"finish_reason":"stop"}]}\n\n',
      );
      response.write(
        'data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}\n\n',
      );
      response.end("data: [DONE]\n\n");
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const events = [];

      for await (const event of adapter.stream({
        providerId: "openai-compatible",
        modelId: "test-model",
        messages: [{ role: "user", content: "Say hello." }],
      })) {
        events.push(event);
      }

      assert.deepEqual(
        events
          .filter((event) => event.type === "text_delta")
          .map((event) => event.text),
        ["Hello ", "world"],
      );
      const completed = events.at(-1);
      assert.equal(completed.type, "completed");
      assert.equal(completed.result.text, "Hello world");
      assert.equal(completed.result.requestId, "stream_test");
      assert.deepEqual(completed.result.usage, {
        inputTokens: 4,
        outputTokens: 2,
        totalTokens: 6,
      });
    },
  );
});

test("rejects an SSE stream that closes before the completion marker", async () => {
  await withServer(
    async (_request, response) => {
      response.writeHead(200, {
        "content-type": "text/event-stream",
        connection: "close",
        "cache-control": "no-cache",
      });
      response.end(
        'data: {"id":"partial_stream","choices":[{"delta":{"content":"partial"},"finish_reason":null}]}\n\n',
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const emitted = [];

      await assert.rejects(
        async () => {
          for await (const event of adapter.stream({
            providerId: "openai-compatible",
            modelId: "test-model",
            messages: [{ role: "user", content: "Say hello." }],
          })) {
            emitted.push(event);
          }
        },
        (error) =>
          error instanceof ProviderError &&
          error.code === "PROTOCOL_ERROR" &&
          error.message.includes("completion marker"),
      );

      assert.deepEqual(emitted, [{ type: "text_delta", text: "partial" }]);
      assert.equal(
        emitted.some((event) => event.type === "completed"),
        false,
      );
    },
  );
});

test("normalizes provider HTTP errors without exposing response bodies or credentials", async () => {
  await withServer(
    async (_request, response) => {
      response.writeHead(429, {
        "content-type": "application/json",
        "retry-after": "2",
      });
      response.end(
        JSON.stringify({
          error: "secret test provider response should not be copied to errors",
        }),
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);

      await assert.rejects(
        adapter.generate({
          providerId: "openai-compatible",
          modelId: "test-model",
          messages: [{ role: "user", content: "Hello." }],
        }),
        (error) => {
          assert.ok(error instanceof ProviderError);
          assert.equal(error.code, "RATE_LIMITED");
          assert.equal(error.retryable, true);
          assert.equal(error.statusCode, 429);
          assert.equal(error.retryAfterMs, 2000);
          assert.equal(
            error.message.includes("test-secret-not-for-logs"),
            false,
          );
          assert.equal(
            error.message.includes("secret test provider response"),
            false,
          );
          return true;
        },
      );
    },
  );
});

test("rejects non-HTTPS remote endpoints and incomplete server configuration", () => {
  assert.throws(
    () =>
      new OpenAiCompatibleProvider({
        baseUrl: "http://provider.example/v1",
        apiKey: "test",
      }),
    /must use HTTPS/,
  );

  assert.throws(
    () =>
      createOpenAiCompatibleProviderFromEnvironment({
        AI_OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:8000/v1",
      }),
    /Both AI_OPENAI_COMPATIBLE_BASE_URL and AI_OPENAI_COMPATIBLE_API_KEY are required/,
  );
});

test("loads the real adapter from server-only environment configuration", () => {
  const adapter = createOpenAiCompatibleProviderFromEnvironment({
    AI_OPENAI_COMPATIBLE_BASE_URL: "http://127.0.0.1:8000/v1",
    AI_OPENAI_COMPATIBLE_API_KEY: "server-side-key",
    AI_OPENAI_COMPATIBLE_MODELS: "model-a, model-b",
    AI_OPENAI_COMPATIBLE_TIMEOUT_MS: "30000",
  });

  assert.equal(adapter.descriptor.providerId, "openai-compatible");
  assert.equal(adapter.descriptor.adapterType, "openai-compatible");
  assert.equal("apiKey" in adapter, false);
});

test("rejects provider redirects without forwarding prompts", async () => {
  let redirectedRequests = 0;

  await withServer(
    async (request, response) => {
      if (request.url === "/redirect-target") {
        redirectedRequests += 1;
        response.writeHead(200);
        response.end("{}");
        return;
      }

      response.writeHead(307, { location: "/redirect-target" });
      response.end();
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);

      await assert.rejects(
        adapter.generate({
          providerId: "openai-compatible",
          modelId: "test-model",
          messages: [{ role: "user", content: "private prompt" }],
        }),
        (error) =>
          error instanceof ProviderError && error.code === "NETWORK_ERROR",
      );
    },
  );

  assert.equal(redirectedRequests, 0);
});

function hangingJsonFetcher() {
  return async (_input, init) =>
    new Response(
      new ReadableStream({
        start(controller) {
          init.signal.addEventListener(
            "abort",
            () => {
              controller.error(
                new DOMException("Request aborted", "AbortError"),
              );
            },
            { once: true },
          );
          controller.enqueue(new TextEncoder().encode("{"));
        },
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
}

test("normalizes a timeout while reading a generation response body", async () => {
  const adapter = new OpenAiCompatibleProvider({
    baseUrl: "http://127.0.0.1:8000/v1",
    apiKey: "test",
    timeoutMs: 100,
    fetcher: hangingJsonFetcher(),
  });

  await assert.rejects(
    adapter.generate({
      providerId: "openai-compatible",
      modelId: "test-model",
      messages: [{ role: "user", content: "Hello." }],
    }),
    (error) =>
      error instanceof ProviderError &&
      error.code === "TIMEOUT" &&
      error.retryable,
  );
});

test("normalizes a timeout while reading the model-list response body", async () => {
  const adapter = new OpenAiCompatibleProvider({
    baseUrl: "http://127.0.0.1:8000/v1",
    apiKey: "test",
    timeoutMs: 100,
    fetcher: hangingJsonFetcher(),
  });

  await assert.rejects(
    adapter.listModels(),
    (error) =>
      error instanceof ProviderError &&
      error.code === "TIMEOUT" &&
      error.retryable,
  );
});

test("enforces the provider generation output size limit", async () => {
  let responseText = "x".repeat(2_000_000);

  await withServer(
    async (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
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
      );
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const result = await adapter.generate({
        providerId: "openai-compatible",
        modelId: "test-model",
        messages: [{ role: "user", content: "Generate a response." }],
      });

      assert.equal(result.text.length, 2_000_000);

      responseText += "x";
      await assert.rejects(
        adapter.generate({
          providerId: "openai-compatible",
          modelId: "test-model",
          messages: [{ role: "user", content: "Generate a response." }],
        }),
        (error) =>
          error instanceof ProviderError &&
          error.code === "PROTOCOL_ERROR" &&
          error.message.includes("maximum output size"),
      );
    },
  );
});

test("rejects oversized SSE output before emitting a completion event", async () => {
  const firstChunk = "a".repeat(1_000_000);
  const secondChunk = "b".repeat(1_000_001);

  await withServer(
    async (_request, response) => {
      response.writeHead(200, {
        "content-type": "text/event-stream",
        connection: "close",
        "cache-control": "no-cache",
      });
      response.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: firstChunk } }],
        })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: secondChunk } }],
        })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    },
    async (baseUrl) => {
      const adapter = provider(baseUrl);
      const events = [];

      await assert.rejects(
        async () => {
          for await (const event of adapter.stream({
            providerId: "openai-compatible",
            modelId: "test-model",
            messages: [{ role: "user", content: "Generate a response." }],
          })) {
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
      assert.equal(
        events.some((event) => event.type === "completed"),
        false,
      );
    },
  );
});
