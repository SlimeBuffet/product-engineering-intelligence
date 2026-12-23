import assert from "node:assert/strict";
import test from "node:test";

import {
  checkProblem,
  connectRepository,
  recordEvidenceCheck,
  recordIssues,
  reviewTask,
  submitEvidence,
} from "@pei/domain";

import { createGitHubClient } from "../dist/github.js";
import { example, fakeGitHub, plannedProduct } from "./helpers.mjs";

const evidence = {
  ...(await example("evidence-TASK-001")),
  pullRequestUrl: "https://github.com/owner/app/pull/1",
};
const sha = evidence.commitSha;
const connected = async () =>
  connectRepository(await plannedProduct(), "owner/app");
const clientFor = (github) =>
  createGitHubClient({ token: "secret-token", fetcher: github.fetcher });

test("publishes each task once, dependencies first", async () => {
  const github = fakeGitHub();
  const client = clientFor(github);
  const state = await connected();
  const first = await client.syncIssues(state);
  assert.equal(first.created, 7);
  const last = github.issues.find((issue) => /^TASK-007/.test(issue.title));
  assert.match(last.body, /Blocked by #\d+, #\d+, #\d+, #\d+\./);
  assert.ok(!github.issues.some((issue) => /#undefined/.test(issue.body)));

  const again = await client.syncIssues(state);
  assert.deepEqual(
    [again.created, again.updated, again.closed, github.issues.length],
    [0, 0, 0, 7],
  );

  // A removed label must not cause a duplicate once the number is known.
  github.issues[0].labels = [];
  const relabelled = await client.syncIssues(recordIssues(state, first.issues));
  assert.equal(relabelled.created, 0);
});

test("closes the issue of an accepted task", async () => {
  const github = fakeGitHub();
  const client = clientFor(github);
  github.commits.add(sha);
  github.pulls[1] = { head: { sha }, merged: false, commits: [] };
  github.checkRuns = [{ status: "completed", conclusion: "success" }];
  let state = submitEvidence(await connected(), evidence);
  await client.syncIssues(state);
  const review = () =>
    reviewTask(state, "TASK-001", {
      reviewedBy: "Reviewer",
      decision: "accepted",
      note: "ok",
    });
  assert.throws(review, /Check the commit on GitHub/);
  state = recordEvidenceCheck(
    state,
    "EVD-001",
    await client.checkEvidence("owner/app", evidence),
  );
  state = review();
  const result = await client.syncIssues(state);
  assert.equal(result.closed, 1);
  assert.equal(
    github.issues.find((issue) => /^TASK-001/.test(issue.title)).state,
    "closed",
  );
});

test("evidence GitHub does not support cannot be accepted", async () => {
  const problem = async (setup) => {
    const github = fakeGitHub();
    github.commits.add(sha);
    github.pulls[1] = {
      head: { sha: "b".repeat(40) },
      merged: false,
      merge_commit_sha: sha,
      commits: [sha],
    };
    setup(github);
    const check = await clientFor(github).checkEvidence("owner/app", evidence);
    const state = recordEvidenceCheck(
      submitEvidence(await connected(), evidence),
      "EVD-001",
      check,
    );
    return checkProblem(state, state.evidence[0]);
  };
  const run = (status, conclusion) => ({ status, conclusion });
  assert.equal(await problem(() => {}), undefined);
  assert.match(await problem((g) => g.commits.clear()), /commit is not in/);
  assert.match(
    await problem((g) => (g.pulls[1].commits = [])),
    /does not contain the commit/,
  );
  assert.match(
    await problem((g) => g.checkRuns.push(run("in_progress", null))),
    /still running/,
  );
  assert.match(
    await problem((g) =>
      g.checkRuns.push(
        run("completed", "success"),
        run("completed", "failure"),
      ),
    ),
    /CI failed/,
  );
  assert.match(
    await problem((g) => (g.status = { state: "error", total_count: 1 })),
    /CI failed/,
  );
});

test("pull requests must belong to the connected repository", async () => {
  const state = await connected();
  assert.throws(
    () =>
      submitEvidence(state, {
        ...evidence,
        pullRequestUrl: "https://github.com/owner/other/pull/1",
      }),
    /not in owner\/app/,
  );
});

test("errors never expose the token", async () => {
  const client = createGitHubClient({
    token: "secret-token",
    fetcher: async () => Response.json({}, { status: 401 }),
  });
  await assert.rejects(client.checkRepository("owner/app"), (error) => {
    assert.match(error.message, /GITHUB_TOKEN is invalid/);
    assert.ok(!error.message.includes("secret-token"));
    return true;
  });
});
