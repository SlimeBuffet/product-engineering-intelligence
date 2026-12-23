import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createProduct, proposeRevision } from "@pei/domain";

import { findDesignReferences } from "../dist/design-catalog.js";
import { startWorkspace } from "../dist/server.js";
import { createScreenDesigner, imageType } from "../dist/stitch.js";
import { writeProduct } from "../dist/store.js";
import { example, plannedProduct } from "./helpers.mjs";

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(16),
]);

/** Behaves like an MCP server that answers with server-sent events. */
function fakeStitch(overrides = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    if (init.method !== "POST") {
      calls.push({ download: url, headers: init.headers });
      return new Response(url.endsWith("html") ? "<p>hi</p>" : PNG);
    }
    const { id, method, params } = JSON.parse(init.body);
    calls.push({ method, params, headers: init.headers });
    if (method === "initialize") {
      return Response.json(
        { jsonrpc: "2.0", id, result: {} },
        { headers: { "mcp-session-id": "session-1" } },
      );
    }
    if (method !== "tools/call") return new Response(null, { status: 202 });
    const base = "https://files.googleusercontent.com/";
    const result =
      params.name === "create_project"
        ? { name: "projects/42" }
        : (overrides.generated ?? {
            outputComponents: [
              { designSystem: {} },
              {
                design: {
                  screens: [
                    {
                      name: "projects/42/screens/s1",
                      htmlCode: { downloadUrl: `${base}s1.html` },
                      screenshot: { downloadUrl: `${base}s1.png` },
                    },
                  ],
                },
              },
            ],
          });
    const reply = JSON.stringify({
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: JSON.stringify(result) }] },
    });
    return new Response(
      `event: message\ndata: {"jsonrpc":"2.0","method":"progress"}\n\nevent: message\ndata: ${reply}\n\n`,
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  return { calls, fetcher };
}
const input = { title: "Kas", prompt: "Draw" };

test("finds references for the product, with readable palettes", async () => {
  const state = proposeRevision(
    createProduct("Ide"),
    "discovery",
    await example("discovery"),
    { kind: "import", name: "test" },
  );
  const found = findDesignReferences(state);
  assert.equal(found.similarProducts[0].type, "Personal Finance Tracker");
  assert.ok(found.fontPairs.length > 0);
  assert.ok(found.guidelines.length > 20);
  assert.ok(JSON.stringify(found).length < 20_000, "stays small in a prompt");
});

test("draws a screen through the Stitch protocol", async () => {
  const stitch = fakeStitch();
  const designer = createScreenDesigner({
    apiKey: "key",
    fetcher: stitch.fetcher,
  });
  const screen = await designer.generate(input);
  assert.equal(screen.projectId, "42");
  assert.equal(screen.remoteScreenId, "s1");
  assert.equal(imageType(screen.image), "image/png");
  assert.equal(screen.html, "<p>hi</p>");
  const tools = stitch.calls.filter((call) => call.method === "tools/call");
  assert.equal(tools[0].headers["mcp-session-id"], "session-1");
  assert.equal(tools[1].params.arguments.projectId, "42");
  for (const { headers } of stitch.calls.filter((call) => call.download)) {
    assert.equal(headers?.["x-goog-api-key"], undefined);
  }
});

test("refuses unexpected download hosts and reports questions", async () => {
  const run = (generated) =>
    createScreenDesigner({
      apiKey: "key",
      fetcher: fakeStitch({ generated }).fetcher,
    }).generate(input);
  const file = { downloadUrl: "https://evil.example/x.png" };
  await assert.rejects(
    run({
      outputComponents: [
        {
          design: {
            screens: [{ id: "s", screenshot: file, htmlCode: file }],
          },
        },
      ],
    }),
    /unexpected download address/,
  );
  await assert.rejects(
    run({ outputComponents: [{ text: "Which color?" }] }),
    /asked instead of drawing: Which color/,
  );
});

test("the workspace stores a drawn screen and an AI review", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pei-design-"));
  const directory = path.join(root, "kas");
  await writeProduct(directory, await plannedProduct(), null);
  const stitch = fakeStitch();
  const dimensions = [
    "task_focus",
    "visual_direction",
    "states_and_errors",
    "accessibility",
  ].map((dimension) => ({
    dimension,
    score: 4,
    evidence: "SCR-001",
    suggestion: "Perjelas.",
  }));
  const workspace = await startWorkspace({
    directory: root,
    port: 0,
    environment: {},
    designer: createScreenDesigner({ apiKey: "k", fetcher: stitch.fetcher }),
    generator: {
      generate: async () => ({
        content: { dimensions },
        producedBy: { kind: "model", name: "critic" },
      }),
    },
  });
  const api = `${workspace.url}/api/products/kas`;
  const post = (action, body) =>
    fetch(`${api}/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const settle = async () => {
    for (let index = 0; index < 200; index += 1) {
      const product = await (await fetch(api)).json();
      if (!product.job) return product;
      assert.equal(product.job.error, undefined);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("The job did not settle.");
  };
  try {
    assert.equal((await fetch(`${api}/screens/SCR-001`)).status, 404);
    assert.equal((await post("screen", { screenId: "SCR-001" })).status, 200);
    let product = await settle();
    assert.equal(product.design.approved[0].image.outdated, false);
    const image = await fetch(`${api}/screens/SCR-001`);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.equal(
      await readFile(path.join(directory, "screens/SCR-001.html"), "utf8"),
      "<p>hi</p>",
    );
    await post("critique", { stage: "ux" });
    product = await settle();
    const ux = product.stages.find((entry) => entry.stage === "ux");
    assert.equal(ux.review.reviewedBy, "critic");
    assert.equal(ux.status, "approved");
  } finally {
    await workspace.close();
    await rm(root, { recursive: true, force: true });
  }
});
