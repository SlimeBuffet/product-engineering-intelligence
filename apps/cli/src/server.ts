import { mkdir, readdir, readFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { ProductStage, ProductState } from "@pei/contracts";
import {
  analyzeImpact,
  approvedRevision,
  approveStage,
  buildReviewPrompt,
  buildStagePrompt,
  checkProblem,
  checkContrast,
  compileDocuments,
  connectRepository,
  createProduct,
  designScreens,
  draftIssues,
  generateStage,
  latestRevision,
  nextActions,
  PRODUCT_STAGES,
  ProductLifecycleError,
  proposeRevision,
  rebaseStage,
  recordEvidenceCheck,
  recordIssues,
  recordReview,
  recordScreenImage,
  reviewQuality,
  reviewTask,
  stageStatus,
  submitEvidence,
  taskProgress,
  traceRequirements,
  type StageGenerator,
} from "@pei/domain";

import { findDesignReferences } from "./design-catalog.js";
import { createGeneratorFromEnvironment } from "./generator.js";
import {
  createGitHubClientFromEnvironment,
  type GitHubClient,
} from "./github.js";
import {
  createScreenDesignerFromEnvironment,
  imageType,
  type ScreenDesigner,
} from "./stitch.js";
import {
  parseStageReply,
  readProduct,
  screenFile,
  writeProduct,
  writeScreen,
} from "./store.js";

const PUBLIC_DIRECTORY = fileURLToPath(new URL("../public/", import.meta.url));
const ASSETS: Readonly<Record<string, readonly [string, string]>> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/preview.js": ["preview.js", "text/javascript; charset=utf-8"],
  "/markdown.js": ["markdown.js", "text/javascript; charset=utf-8"],
};
const MAX_BODY_BYTES = 4_000_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface WorkspaceOptions {
  directory: string;
  port: number;
  environment?: NodeJS.ProcessEnv;
  /** Injected in tests; otherwise configured from the environment. */
  generator?: StageGenerator;
  github?: GitHubClient;
  designer?: ScreenDesigner;
}

interface Job {
  kind: "stage" | "review" | "screen";
  stage: ProductStage;
  screenId?: string;
  startedAt: string;
  error?: string;
}

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function field(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, `${name} is required.`);
  }
  return value;
}

function stageField(body: Record<string, unknown>): ProductStage {
  const stage = PRODUCT_STAGES.find((entry) => entry === body["stage"]);
  if (!stage) throw new HttpError(400, "stage is invalid.");
  return stage;
}

const optionalFeedback = (body: Record<string, unknown>) =>
  typeof body["feedback"] === "string" && body["feedback"].trim()
    ? { feedback: body["feedback"] }
    : {};

async function readBody(
  request: http.IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Too much data.");
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "The request is not valid JSON.");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new HttpError(400, "The request must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

/**
 * Single-user workspace on the loopback interface. It has no login, so every
 * request must target the loopback host and writes must come from this page.
 */
export async function startWorkspace(
  options: WorkspaceOptions,
): Promise<{ url: string; close: () => Promise<void> }> {
  const root = path.resolve(options.directory);
  const environment = options.environment ?? process.env;
  await mkdir(root, { recursive: true });
  const jobs = new Map<string, Job>();
  const queues = new Map<string, Promise<unknown>>();

  const generator = () =>
    options.generator ?? createGeneratorFromEnvironment(environment);
  const github = () =>
    options.github ?? createGitHubClientFromEnvironment(environment);
  const designer = () =>
    options.designer ?? createScreenDesignerFromEnvironment(environment);
  const available = (create: () => unknown) => {
    try {
      create();
      return true;
    } catch {
      return false;
    }
  };

  const directoryOf = (slug: string) => {
    if (!SLUG.test(slug)) throw new HttpError(404, "Product not found.");
    return path.join(root, slug);
  };

  /** Runs one change at a time per product, always on the stored state. */
  function change(
    slug: string,
    operation: (state: ProductState) => ProductState | Promise<ProductState>,
  ): Promise<void> {
    const run = async () => {
      const directory = directoryOf(slug);
      const state = await readProduct(directory);
      await writeProduct(directory, await operation(state), state);
    };
    const next = (queues.get(slug) ?? Promise.resolve()).then(run, run);
    queues.set(slug, next);
    return next;
  }

  async function listProducts() {
    const entries = await readdir(root, { withFileTypes: true });
    const products = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && SLUG.test(entry.name))
        .map(async ({ name: slug }) => {
          try {
            const state = await readProduct(path.join(root, slug));
            return [
              {
                slug,
                name:
                  latestRevision(state, "discovery")?.content.productName ??
                  slug,
                next: nextActions(state)[0],
              },
            ];
          } catch (error) {
            // Show a damaged product instead of silently hiding it.
            const message = error instanceof Error ? error.message : "";
            return message.startsWith("No product in")
              ? []
              : [{ slug, name: slug, error: message }];
          }
        }),
    );
    return products.flat();
  }

  function view(slug: string, state: ProductState) {
    const ux = latestRevision(state, "ux")?.content;
    return {
      slug,
      name: latestRevision(state, "discovery")?.content.productName ?? slug,
      idea: state.idea,
      repository: state.repository,
      job: jobs.get(slug),
      canGenerate: available(generator),
      canUseGitHub: available(github),
      canDesign: available(designer),
      design: ux && {
        system: ux.designSystem,
        contrast: checkContrast(ux.designSystem),
        screens: ux.screens,
        approved: designScreens(state).map(({ screenId, designHash }) => {
          const image = state.screenImages?.find(
            (entry) => entry.screenId === screenId,
          );
          return {
            screenId,
            image: image && {
              version: image.createdAt,
              outdated: image.designHash !== designHash,
            },
          };
        }),
      },
      stages: PRODUCT_STAGES.map((stage) => {
        const latest = latestRevision(state, stage);
        return {
          stage,
          status: stageStatus(state, stage),
          revision: latest?.revision,
          producedBy: latest?.producedBy.name,
          approvedBy: latest?.approval?.approvedBy,
          hasApproved: Boolean(approvedRevision(state, stage)),
          findings: reviewQuality(state, stage),
          review: latest?.review,
        };
      }),
      documents: Object.fromEntries(compileDocuments(state)),
      impact: analyzeImpact(state),
      next: nextActions(state),
      requirements: traceRequirements(state).map((entry) => ({
        id: entry.requirement.id,
        title: entry.requirement.title,
        priority: entry.requirement.priority,
        status: entry.status,
        designIds: entry.designIds,
        tasks: entry.tasks.map(({ task, status }) => ({ id: task.id, status })),
        commits: entry.commits,
        pullRequests: entry.pullRequests,
      })),
      criteria: Object.fromEntries(
        (approvedRevision(state, "prd")?.content.requirements ?? []).flatMap(
          (requirement) =>
            requirement.acceptanceCriteria.map((item) => [item.id, item]),
        ),
      ),
      tasks: taskProgress(state).map((entry) => ({
        ...entry,
        issue: state.issues.find((issue) => issue.taskId === entry.task.id),
        review: state.reviews.find(
          (review) => review.evidenceId === entry.evidence?.id,
        ),
        checkProblem: entry.evidence && checkProblem(state, entry.evidence),
      })),
      issueCount: draftIssues(state).length,
    };
  }

  /** Runs slow work in the background; only one job per product. */
  function startJob(
    slug: string,
    description: Omit<Job, "startedAt" | "error">,
    work: () => Promise<void>,
  ): void {
    const running = jobs.get(slug);
    if (running && !running.error) {
      throw new HttpError(409, "Another job is still running.");
    }
    const job: Job = { ...description, startedAt: new Date().toISOString() };
    jobs.set(slug, job);
    void work().then(
      () => jobs.delete(slug),
      (error: unknown) => jobs.set(slug, { ...job, error: describe(error) }),
    );
  }

  async function startGeneration(slug: string, body: Record<string, unknown>) {
    const stage = stageField(body);
    const state = await readProduct(directoryOf(slug));
    const source = generator();
    const input = {
      ...optionalFeedback(body),
      designReferences: findDesignReferences(state),
    };
    buildStagePrompt(state, stage, input); // Reports missing approvals now.
    startJob(slug, { kind: "stage", stage }, async () => {
      const generated = latestRevision(
        await generateStage(state, stage, source, input),
        stage,
      )!;
      // Other changes may have been saved while the model was working.
      await change(slug, (current) =>
        proposeRevision(
          current,
          stage,
          generated.content,
          generated.producedBy,
        ),
      );
    });
  }

  async function startReview(slug: string, body: Record<string, unknown>) {
    const stage = stageField(body);
    const state = await readProduct(directoryOf(slug));
    const source = generator();
    const prompt = buildReviewPrompt(state, stage);
    const { revision } = latestRevision(state, stage)!;
    startJob(slug, { kind: "review", stage }, async () => {
      const { content, producedBy } = await source.generate(prompt);
      await change(slug, (current) => {
        if (latestRevision(current, stage)?.revision !== revision) {
          throw new Error("The document changed during the review.");
        }
        return recordReview(current, stage, content, producedBy.name);
      });
    });
  }

  async function startScreen(slug: string, body: Record<string, unknown>) {
    const directory = directoryOf(slug);
    const state = await readProduct(directory);
    const screen = designScreens(state).find(
      (entry) => entry.screenId === body["screenId"],
    );
    if (!screen) throw new HttpError(409, "Approve UI/UX first.");
    const source = designer();
    startJob(
      slug,
      { kind: "screen", stage: "ux", screenId: screen.screenId },
      async () => {
        const projectId = state.screenImages?.[0]?.projectId;
        const result = await source.generate({
          title: slug,
          prompt: screen.prompt,
          ...(projectId ? { projectId } : {}),
        });
        await change(slug, async (current) => {
          await writeScreen(directory, screen.screenId, result);
          return recordScreenImage(current, {
            screenId: screen.screenId,
            designHash: screen.designHash,
            projectId: result.projectId,
            remoteScreenId: result.remoteScreenId,
            createdAt: new Date().toISOString(),
          });
        });
      },
    );
  }

  async function act(
    slug: string,
    action: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    switch (action) {
      case "generate":
        return startGeneration(slug, body);
      case "critique":
        return startReview(slug, body);
      case "screen":
        return startScreen(slug, body);
      case "critique-prompt": {
        const prompt = buildReviewPrompt(
          await readProduct(directoryOf(slug)),
          stageField(body),
        );
        return { prompt: `${prompt.system}\n\n${prompt.user}` };
      }
      case "critique-import":
        return change(slug, (state) =>
          recordReview(
            state,
            stageField(body),
            parseStageReply(field(body, "reply")),
            "pasted reply",
          ),
        );
      case "dismiss":
        if (jobs.get(slug)?.error) jobs.delete(slug);
        return;
      case "prompt": {
        const state = await readProduct(directoryOf(slug));
        const prompt = buildStagePrompt(state, stageField(body), {
          ...optionalFeedback(body),
          designReferences: findDesignReferences(state),
        });
        return { prompt: `${prompt.system}\n\n${prompt.user}` };
      }
      case "import":
        return change(slug, (state) =>
          proposeRevision(
            state,
            stageField(body),
            parseStageReply(field(body, "reply")),
            { kind: "import", name: "pasted reply" },
          ),
        );
      case "approve":
        return change(slug, (state) => {
          const stage = stageField(body);
          // Approve what the reader saw, not a revision that arrived since.
          if (latestRevision(state, stage)?.revision !== body["revision"]) {
            throw new HttpError(409, "A newer revision exists. Read it first.");
          }
          return approveStage(state, stage, field(body, "by"));
        });
      case "rebase":
        return change(slug, (state) => rebaseStage(state, stageField(body)));
      case "evidence":
        return change(slug, (state) => submitEvidence(state, body["evidence"]));
      case "review":
        return change(slug, (state) => {
          const decision = field(body, "decision");
          if (decision !== "accepted" && decision !== "rejected") {
            throw new HttpError(400, "decision is invalid.");
          }
          return reviewTask(state, field(body, "taskId"), {
            reviewedBy: field(body, "by"),
            decision,
            note: field(body, "note"),
          });
        });
      case "connect":
        return change(slug, async (state) => {
          const connected = connectRepository(state, field(body, "repository"));
          await github().checkRepository(connected.repository!);
          return connected;
        });
      case "repository": {
        const { repository } = await readProduct(directoryOf(slug));
        if (!repository)
          throw new HttpError(409, "No repository is connected.");
        return github().checkRepository(repository);
      }
      case "issues": {
        let summary = {};
        await change(slug, async (state) => {
          const { issues, ...counts } = await github().syncIssues(state);
          summary = counts;
          return recordIssues(state, issues);
        });
        return summary;
      }
      case "check":
        return change(slug, async (state) => {
          const taskId = field(body, "taskId");
          const evidence = taskProgress(state).find(
            (entry) => entry.task.id === taskId,
          )?.evidence;
          if (!evidence || !state.repository) {
            throw new HttpError(409, "There is no evidence to check.");
          }
          return recordEvidenceCheck(
            state,
            evidence.id,
            await github().checkEvidence(state.repository, evidence.input),
          );
        });
      default:
        throw new HttpError(404, "Unknown action.");
    }
  }

  function describe(error: unknown): string {
    if (error instanceof ProductLifecycleError && error.issues.length > 0) {
      return `${error.message}\n${error.issues
        .slice(0, 20)
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("\n")}`;
    }
    return error instanceof Error ? error.message : "Unexpected error.";
  }

  async function handle(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    const { port } = server.address() as AddressInfo;
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    // Blocks DNS rebinding and requests sent by other websites.
    if (!hosts.includes(request.headers.host ?? "")) {
      throw new HttpError(403, "Unexpected host.");
    }
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const asset = ASSETS[pathname];
    if (request.method === "GET" && asset) {
      response.writeHead(200, { "content-type": asset[1] });
      response.end(await readFile(path.join(PUBLIC_DIRECTORY, asset[0])));
      return;
    }
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const [, api, collection, slug, action, ...rest] = pathname.split("/");
    if (
      request.method === "GET" &&
      api === "api" &&
      collection === "products" &&
      action === "screens" &&
      rest.length === 1 &&
      /^SCR-\d{3}$/.test(rest[0]!)
    ) {
      const image = await readFile(
        screenFile(directoryOf(slug!), rest[0]!, "img"),
      ).catch(() => {
        throw new HttpError(404, "Not found.");
      });
      const type = imageType(image);
      if (!type) throw new HttpError(404, "Not found.");
      response.writeHead(200, { "content-type": type });
      response.end(image);
      return;
    }
    if (api !== "api" || collection !== "products" || rest.length > 0) {
      throw new HttpError(404, "Not found.");
    }
    if (request.method === "GET" && !action) {
      send(
        200,
        slug
          ? view(slug, await readProduct(directoryOf(slug)))
          : { products: await listProducts() },
      );
      return;
    }
    if (request.method !== "POST") throw new HttpError(405, "Not allowed.");
    const { origin } = request.headers;
    if (
      !request.headers["content-type"]?.startsWith("application/json") ||
      (origin && !hosts.some((host) => origin === `http://${host}`))
    ) {
      throw new HttpError(403, "The request did not come from this page.");
    }
    const body = await readBody(request);
    if (!slug) {
      const name = field(body, "name")
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 60)
        .replace(/^-+|-+$/g, "");
      if (!name) throw new HttpError(400, "The name needs letters or numbers.");
      await writeProduct(
        directoryOf(name),
        createProduct(field(body, "idea")),
        null,
      );
      send(201, { slug: name });
      return;
    }
    if (!action) throw new HttpError(405, "Not allowed.");
    const result = await act(slug, action, body);
    send(200, {
      result,
      product: view(slug, await readProduct(directoryOf(slug))),
    });
  }

  const server = http.createServer((request, response) => {
    response.setHeader("cache-control", "no-store");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader(
      "content-security-policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    handle(request, response).catch((error: unknown) => {
      const status =
        error instanceof HttpError || error instanceof ProductLifecycleError
          ? error.statusCode
          : error instanceof Error && error.message.startsWith("No product in")
            ? 404
            : 400;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: describe(error) }));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
