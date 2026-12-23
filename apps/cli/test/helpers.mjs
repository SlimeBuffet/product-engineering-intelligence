import { readFile } from "node:fs/promises";

import {
  approveStage,
  createProduct,
  PRODUCT_STAGES,
  proposeRevision,
} from "@pei/domain";

export const example = async (name) =>
  JSON.parse(
    await readFile(
      new URL(`../../../examples/family-finance/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

export async function plannedProduct() {
  let state = createProduct("Aplikasi keuangan keluarga");
  for (const stage of PRODUCT_STAGES) {
    state = approveStage(
      proposeRevision(state, stage, await example(stage), {
        kind: "import",
        name: "test",
      }),
      stage,
      "Owner",
    );
  }
  return state;
}

/** In-memory GitHub REST API with the behaviour the client relies on. */
export function fakeGitHub() {
  const github = {
    issues: [],
    requests: [],
    commits: new Set(),
    pulls: {},
    checkRuns: [],
    status: { state: "pending", total_count: 0 },
  };
  github.fetcher = async (url, { method, headers, body }) => {
    const { pathname, searchParams } = new URL(url);
    const input = body && JSON.parse(body);
    github.requests.push({ method, pathname, headers, input });
    const reply = (value, status = 200) => Response.json(value, { status });
    const path = pathname.replace("/repos/owner/app", "");
    if (path === pathname) return reply({}, 404);
    if (path === "") return reply({ private: true });
    if (path === "/issues" && method === "GET") {
      const page = Number(searchParams.get("page"));
      const label = searchParams.get("labels");
      return reply(
        github.issues
          .filter((issue) => issue.labels.includes(label))
          .slice((page - 1) * 100, page * 100),
      );
    }
    if (path === "/issues") {
      const number = github.issues.length + 1;
      const issue = {
        ...input,
        number,
        state: "open",
        html_url: `https://github.com/owner/app/issues/${number}`,
      };
      github.issues.push(issue);
      return reply(issue, 201);
    }
    const issue = /^\/issues\/(\d+)$/.exec(path);
    if (issue) {
      const target = github.issues[Number(issue[1]) - 1];
      if (method === "PATCH") Object.assign(target, input);
      return target ? reply(target) : reply({}, 404);
    }
    const commit = /^\/commits\/(\w+)(\/.*)?$/.exec(path);
    if (commit) {
      if (!github.commits.has(commit[1])) return reply({}, 422);
      if (commit[2] === "/check-runs") {
        return reply({ check_runs: github.checkRuns });
      }
      return reply(commit[2] === "/status" ? github.status : {});
    }
    const pull = /^\/pulls\/(\d+)(\/commits)?$/.exec(path);
    const found = pull && github.pulls[pull[1]];
    if (!found) return reply({}, 404);
    return reply(pull[2] ? found.commits.map((sha) => ({ sha })) : found);
  };
  return github;
}
