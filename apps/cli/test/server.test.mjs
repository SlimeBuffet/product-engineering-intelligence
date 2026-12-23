import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createGitHubClient } from "../dist/github.js";
import { startWorkspace } from "../dist/server.js";
import { example, fakeGitHub } from "./helpers.mjs";

async function withWorkspace(options, run) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pei-serve-"));
  const workspace = await startWorkspace({
    directory,
    port: 0,
    environment: {},
    ...options,
  });
  const call = async (route, body) => {
    const response = await fetch(`${workspace.url}/api/products${route}`, {
      ...(body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    await run({ call, url: workspace.url });
  } finally {
    await workspace.close();
    await rm(directory, { recursive: true, force: true });
  }
}

/** Sends headers that fetch does not allow callers to set. */
const raw = (url, headers, method = "GET") =>
  new Promise((resolve, reject) => {
    const request = http.request(url, { method, headers }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("error", reject);
    request.end(method === "POST" ? "{}" : undefined);
  });

test("runs a product from idea to an accepted task over HTTP", async () => {
  const gitHub = fakeGitHub();
  const evidence = {
    ...(await example("evidence-TASK-001")),
    pullRequestUrl: "https://github.com/owner/app/pull/1",
  };
  gitHub.commits.add(evidence.commitSha);
  gitHub.pulls[1] = { head: { sha: evidence.commitSha }, commits: [] };
  const github = createGitHubClient({ token: "t", fetcher: gitHub.fetcher });
  await withWorkspace({ github }, async ({ call }) => {
    const created = await call("", { name: "Kas Keluarga", idea: "Ide" });
    assert.deepEqual(created, { status: 201, body: { slug: "kas-keluarga" } });
    assert.equal(
      (await call("", { name: "kas keluarga", idea: "x" })).status,
      400,
    );

    const act = (action, body) => call(`/kas-keluarga/${action}`, body);
    for (const stage of ["discovery", "prd", "ux", "architecture", "tasks"]) {
      const reply = `\`\`\`json\n${JSON.stringify(await example(stage))}\n\`\`\``;
      assert.equal((await act("import", { stage, reply })).status, 200);
      const outdated = await act("approve", {
        stage,
        by: "Owner",
        revision: 9,
      });
      assert.equal(outdated.status, 409);
      assert.equal(
        (await act("approve", { stage, by: "Owner", revision: 1 })).status,
        200,
      );
    }
    assert.equal(
      (await act("connect", { repository: "owner/app" })).status,
      200,
    );
    assert.equal((await act("issues", {})).body.result.created, 7);
    assert.equal((await act("evidence", { evidence })).status, 200);
    const review = {
      taskId: "TASK-001",
      by: "Reviewer",
      decision: "accepted",
      note: "ok",
    };
    assert.match((await act("review", review)).body.error, /Check the commit/);
    await act("check", { taskId: "TASK-001" });
    const { product } = (await act("review", review)).body;
    assert.equal(product.tasks[0].status, "accepted");
    assert.equal(product.tasks[0].issue.number, 1);
  });
});

test("generation runs in the background and keeps failures visible", async () => {
  const content = await example("discovery");
  let finish;
  const replies = [
    new Promise((resolve) => (finish = resolve)),
    Promise.reject(new Error("model unavailable")),
  ];
  replies[1].catch(() => {});
  const generator = { generate: () => replies.shift() };
  await withWorkspace({ generator }, async ({ call }) => {
    await call("", { name: "a1", idea: "Ide" });
    const start = () => call("/a1/generate", { stage: "discovery" });
    assert.equal((await start()).body.product.job.stage, "discovery");
    assert.equal((await start()).status, 409);
    finish({ content, producedBy: { kind: "model", name: "m" } });
    const settle = async (done) => {
      for (let index = 0; index < 100; index += 1) {
        const { body } = await call("/a1");
        if (done(body)) return body;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error("The job did not settle.");
    };
    const ready = await settle((body) => !body.job);
    assert.equal(ready.stages[0].status, "awaiting_approval");
    await start();
    const failed = await settle((body) => body.job?.error);
    assert.equal(failed.job.error, "model unavailable");
    assert.equal(failed.stages[0].revision, 1);
  });
});

test("simultaneous changes are applied one after another", async () => {
  await withWorkspace({}, async ({ call }) => {
    await call("", { name: "a1", idea: "Ide" });
    const reply = JSON.stringify(await example("discovery"));
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call("/a1/import", { stage: "discovery", reply }),
      ),
    );
    assert.ok(results.every((result) => result.status === 200));
    assert.equal((await call("/a1")).body.stages[0].revision, 5);
  });
});

test("rejects other hosts, other websites and unsafe names", async () => {
  await withWorkspace({}, async ({ call, url }) => {
    const { host } = new URL(url);
    assert.equal(await raw(url, { host: "evil.example" }), 403);
    const post = (headers) => raw(`${url}/api/products`, headers, "POST");
    const json = { host, "content-type": "application/json" };
    assert.equal(await post({ ...json, origin: "https://evil.example" }), 403);
    assert.equal(await post({ host, "content-type": "text/plain" }), 403);
    assert.equal(await post({ ...json, origin: url }), 400);
    assert.equal((await call("/..%2f..%2fetc")).status, 404);
    assert.equal((await call("/missing")).status, 404);
    const page = await fetch(url);
    assert.match(
      page.headers.get("content-security-policy"),
      /script-src 'self'/,
    );
  });
});
