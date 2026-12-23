import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createStageGenerator } from "../dist/generator.js";
import { runCli } from "../dist/main.js";

const examples = fileURLToPath(
  new URL("../../../examples/family-finance/", import.meta.url),
);
const stages = ["discovery", "prd", "ux", "architecture", "tasks"];

async function withProduct(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pei-cli-"));
  const directory = path.join(root, "product");
  const lines = [];
  const cli = (...args) => runCli(args, { print: (line) => lines.push(line) });
  try {
    await cli("init", directory, "--idea", "Aplikasi keuangan keluarga");
    await run({ directory, cli, lines });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("takes an idea through to a reviewed task", async () => {
  await withProduct(async ({ directory, cli, lines }) => {
    for (const stage of stages) {
      await cli(
        "import",
        directory,
        stage,
        path.join(examples, `${stage}.json`),
      );
      await access(path.join(directory, "output/proposals", `${stage}.md`));
      await cli("approve", directory, stage, "--by", "Owner");
      await assert.rejects(
        access(path.join(directory, "output/proposals", `${stage}.md`)),
      );
    }
    const report = path.join(examples, "evidence-TASK-001.json");
    await cli("evidence", directory, report);
    await cli(
      "review",
      directory,
      "TASK-001",
      "--by",
      "Reviewer",
      "--decision",
      "accepted",
      "--note",
      "Checked",
    );
    assert.ok(lines.some((line) => /Build TASK-002/.test(line)));
    const trace = await readFile(
      path.join(directory, "output/traceability.md"),
      "utf8",
    );
    assert.match(trace, /TASK-001 \(accepted\)/);
    assert.match(trace, /0123456789ab/);
  });
});

test("never overwrites a product or removes files it did not generate", async () => {
  await withProduct(async ({ directory, cli }) => {
    await assert.rejects(
      cli("init", directory, "--idea", "Lain"),
      /already contains a product/,
    );
    const own = path.join(directory, "output/notes.md");
    await writeFile(own, "mine");
    await cli(
      "import",
      directory,
      "discovery",
      path.join(examples, "discovery.json"),
    );
    assert.equal(await readFile(own, "utf8"), "mine");
  });
});

test("generates a stage through a provider and repairs invalid replies", async () => {
  await withProduct(async ({ directory }) => {
    const valid = await readFile(path.join(examples, "discovery.json"), "utf8");
    const replies = ["not json", valid];
    const requests = [];
    const provider = {
      descriptor: { providerId: "fake" },
      generate: async (request) => {
        requests.push(request);
        return {
          requestId: "r",
          providerId: "fake",
          modelId: request.modelId,
          text: replies.shift(),
          finishReason: "stop",
          latencyMs: 0,
          completedAt: new Date().toISOString(),
        };
      },
    };
    const generator = createStageGenerator(provider, "model-1");
    await runCli(["generate", directory], { generator, print: () => {} });
    const state = JSON.parse(
      await readFile(path.join(directory, "product.json"), "utf8"),
    );
    assert.deepEqual(state.revisions[0].producedBy, {
      kind: "model",
      name: "fake/model-1",
    });
    assert.equal(state.revisions[0].approval, undefined);
    assert.match(requests[1].messages.at(-1).content, /INVALID_JSON/);
  });
});

test("a cut-off reply is reported instead of retried", async () => {
  let calls = 0;
  const generator = createStageGenerator(
    {
      descriptor: { providerId: "fake" },
      generate: async () => {
        calls += 1;
        return { text: '{"productName":', finishReason: "length" };
      },
    },
    "model-1",
  );
  await assert.rejects(
    generator.generate({ stage: "discovery", system: "s", user: "u" }),
    /PEI_MAX_OUTPUT_TOKENS/,
  );
  assert.equal(calls, 1);
});
