import type {
  EvidenceCheck,
  ProductState,
  TaskEvidenceInput,
  TaskIssue,
} from "@pei/contracts";
import { draftIssues, taskProgress, type IssueDraft } from "@pei/domain";

const ISSUE_LABEL = "pei";
const MAX_BODY = 60_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

export interface IssueSyncResult {
  issues: TaskIssue[];
  created: number;
  updated: number;
  closed: number;
}

export interface GitHubClient {
  checkRepository(repository: string): Promise<{ private: boolean }>;
  syncIssues(state: ProductState): Promise<IssueSyncResult>;
  checkEvidence(
    repository: string,
    evidence: TaskEvidenceInput,
  ): Promise<EvidenceCheck>;
}

interface RemoteIssue {
  number: number;
  html_url: string;
  state: string;
  body: string | null;
  pull_request?: unknown;
}

const marker = (productId: string, issue: IssueDraft) =>
  `<!-- pei product=${productId} task=${issue.key} contract=${issue.contract} -->`;

/** Dependencies first, so a body can link to issue numbers that exist. */
function inDependencyOrder(issues: readonly IssueDraft[]): IssueDraft[] {
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const ordered = new Set<IssueDraft>();
  const visit = (issue: IssueDraft) => {
    if (ordered.has(issue)) return;
    for (const key of issue.dependsOn) visit(byKey.get(key)!);
    ordered.add(issue);
  };
  issues.forEach(visit);
  return [...ordered];
}

export function createGitHubClient(options: {
  token: string;
  apiUrl?: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}): GitHubClient {
  const apiUrl = (options.apiUrl ?? "https://api.github.com").replace(
    /\/+$/,
    "",
  );
  const fetcher = options.fetcher ?? fetch;

  async function call<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T | null> {
    let response: Response;
    try {
      response = await fetcher(`${apiUrl}${path}`, {
        method,
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${options.token}`,
          "content-type": "application/json",
          "user-agent": "product-engineering-intelligence",
          "x-github-api-version": "2022-11-28",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new Error("GitHub could not be reached.", { cause: error });
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      const hint =
        response.status === 401
          ? "GITHUB_TOKEN is invalid or expired."
          : response.status === 403 || response.status === 429
            ? "The token lacks permission or the rate limit is reached."
            : "Try again later.";
      throw new Error(`GitHub replied with HTTP ${response.status}. ${hint}`);
    }
    return (await response.json()) as T;
  }

  async function listAll<T>(
    path: string,
    select: (page: unknown) => T[] = (page) => page as T[],
  ): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const separator = path.includes("?") ? "&" : "?";
      const result = await call(
        "GET",
        `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`,
      );
      if (result === null) throw new Error(`GitHub has no ${path}.`);
      const entries = select(result);
      items.push(...entries);
      if (entries.length < PAGE_SIZE) return items;
    }
    throw new Error(`GitHub returned too many results for ${path}.`);
  }

  async function ciState(
    repository: string,
    sha: string,
  ): Promise<EvidenceCheck["ci"]> {
    const runs = await listAll<{ status: string; conclusion: string | null }>(
      `/repos/${repository}/commits/${sha}/check-runs`,
      (page) => (page as { check_runs: [] }).check_runs,
    );
    const legacy = await call<{ state: string; total_count: number }>(
      "GET",
      `/repos/${repository}/commits/${sha}/status`,
    );
    const outcomes = runs.map((run) =>
      run.status !== "completed"
        ? "pending"
        : ["success", "neutral", "skipped"].includes(run.conclusion ?? "")
          ? "success"
          : "failure",
    );
    if (legacy && legacy.total_count > 0) {
      outcomes.push(
        legacy.state === "success" || legacy.state === "pending"
          ? legacy.state
          : "failure",
      );
    }
    if (outcomes.includes("failure")) return "failure";
    if (outcomes.includes("pending")) return "pending";
    return outcomes.length > 0 ? "success" : "none";
  }

  return {
    async checkRepository(repository) {
      const found = await call<{ private: boolean }>(
        "GET",
        `/repos/${repository}`,
      );
      if (!found) {
        throw new Error(
          `${repository} does not exist or the token cannot see it.`,
        );
      }
      return { private: found.private };
    },

    async syncIssues(state) {
      const { repository, productId } = state;
      if (!repository) throw new Error("Connect a GitHub repository first.");
      const base = `/repos/${repository}/issues`;
      // The label limits matches to issues created by someone with write access.
      const remote = (
        await listAll<RemoteIssue>(`${base}?state=all&labels=${ISSUE_LABEL}`)
      ).filter((issue) => !issue.pull_request);
      const accepted = new Set(
        taskProgress(state)
          .filter((entry) => entry.status === "accepted")
          .map((entry) => entry.task.id),
      );
      const result: IssueSyncResult = {
        issues: [],
        created: 0,
        updated: 0,
        closed: 0,
      };
      const numbers = new Map<string, number>();

      for (const draft of inDependencyOrder(draftIssues(state))) {
        const stamp = marker(productId, draft);
        const identity = `<!-- pei product=${productId} task=${draft.key} `;
        const dependencies = draft.dependsOn
          .map((key) => `#${numbers.get(key)}`)
          .join(", ");
        const text =
          draft.body.length > MAX_BODY
            ? `${draft.body.slice(0, MAX_BODY)}\n\n_Shortened. The full brief is in output/tasks/${draft.key}.md._\n`
            : draft.body;
        const body = `${stamp}\n${dependencies ? `Blocked by ${dependencies}.\n\n` : ""}${text}`;

        let issue = remote.find((entry) => entry.body?.startsWith(identity));
        const known = state.issues.find((entry) => entry.taskId === draft.key);
        if (!issue && known) {
          // Still ours if the label was removed or the list is behind.
          const found = await call<RemoteIssue>(
            "GET",
            `${base}/${known.number}`,
          );
          if (found?.body?.startsWith(identity)) issue = found;
        }
        if (!issue) {
          const created = await call<RemoteIssue>("POST", base, {
            title: draft.title,
            body,
            labels: [ISSUE_LABEL, ...draft.labels],
          });
          if (!created) {
            throw new Error(`Issues are not available in ${repository}.`);
          }
          issue = created;
          result.created += 1;
        } else if (!issue.body?.startsWith(stamp)) {
          await call("PATCH", `${base}/${issue.number}`, {
            title: draft.title,
            body,
            ...(accepted.has(draft.key) ? {} : { state: "open" }),
          });
          result.updated += 1;
        }
        if (accepted.has(draft.key) && issue.state === "open") {
          await call("PATCH", `${base}/${issue.number}`, {
            state: "closed",
            state_reason: "completed",
          });
          result.closed += 1;
        }
        numbers.set(draft.key, issue.number);
        result.issues.push({
          taskId: draft.key,
          number: issue.number,
          url: issue.html_url,
        });
      }
      return result;
    },

    async checkEvidence(repository, evidence) {
      const { commitSha, pullRequestUrl } = evidence;
      // GitHub answers 422 for a well-formed SHA that it does not know.
      const commitFound = Boolean(
        await call("GET", `/repos/${repository}/commits/${commitSha}`).catch(
          (error: unknown) => {
            if (error instanceof Error && error.message.includes("HTTP 422")) {
              return null;
            }
            throw error;
          },
        ),
      );
      let pullRequestContainsCommit: boolean | undefined;
      if (pullRequestUrl) {
        const number = pullRequestUrl.split("/").at(-1);
        const path = `/repos/${repository}/pulls/${number}`;
        const pull = await call<{
          head: { sha: string };
          merge_commit_sha: string | null;
          merged: boolean;
        }>("GET", path);
        pullRequestContainsCommit =
          pull !== null &&
          (pull.head.sha === commitSha ||
            (pull.merged && pull.merge_commit_sha === commitSha) ||
            (await listAll<{ sha: string }>(`${path}/commits`)).some(
              (commit) => commit.sha === commitSha,
            ));
      }
      return {
        repository,
        commitFound,
        ...(pullRequestContainsCommit === undefined
          ? {}
          : { pullRequestContainsCommit }),
        ci: commitFound ? await ciState(repository, commitSha) : "none",
        checkedAt: (options.now?.() ?? new Date()).toISOString(),
      };
    },
  };
}

export function createGitHubClientFromEnvironment(
  environment: NodeJS.ProcessEnv,
): GitHubClient {
  const token = environment["GITHUB_TOKEN"]?.trim();
  if (!token) throw new Error("Set GITHUB_TOKEN to use GitHub.");
  const apiUrl = environment["GITHUB_API_URL"]?.trim();
  return createGitHubClient({ token, ...(apiUrl ? { apiUrl } : {}) });
}
