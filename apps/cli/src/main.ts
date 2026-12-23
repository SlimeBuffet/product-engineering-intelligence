import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import type { ProductStage, ProductState } from "@pei/contracts";
import {
  analyzeImpact,
  approvedRevision,
  approveStage,
  buildReviewPrompt,
  buildStagePrompt,
  connectRepository,
  createProduct,
  draftIssues,
  generateStage,
  latestRevision,
  nextActions,
  PRODUCT_STAGES,
  ProductLifecycleError,
  proposeRevision,
  rebaseStage,
  recordReview,
  reviewQuality,
  recordEvidenceCheck,
  recordIssues,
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
import { startWorkspace } from "./server.js";
import { parseStageReply, readProduct, writeProduct } from "./store.js";

const USAGE = `Usage: npm run pei -- <command> <directory> [options]

  serve [products-directory] [--port 4170]     Open the local workspace
  init <directory> --idea "<product idea>"
  generate <directory> [stage] [--feedback "<changes>"]
  prompt <directory> <stage> [--feedback "<changes>"]
  import <directory> <stage> <file>
  quality <directory> <stage>
  critique <directory> <stage>
  approve <directory> <stage> --by <name>
  rebase <directory> <stage>
  impact <directory>
  evidence <directory> <file.json>
  review <directory> <task> --by <name> --decision accepted|rejected --note "<why>"
  connect <directory> <owner/repository>
  issues <directory> [--confirm]
  check <directory> <task>
  status <directory>

Stages: ${PRODUCT_STAGES.join(", ")}`;

export interface CliOptions {
  print?: (line: string) => void;
  /** Injected in tests; otherwise configured from the environment. */
  generator?: StageGenerator;
  github?: GitHubClient;
}

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`Missing ${name}.\n\n${USAGE}`);
  return value;
}

function toStage(value: string | undefined): ProductStage {
  const stage = PRODUCT_STAGES.find((entry) => entry === value);
  if (!stage) throw new Error(`Unknown stage "${value ?? ""}".\n\n${USAGE}`);
  return stage;
}

function printStatus(state: ProductState, print: (line: string) => void) {
  print("Stages");
  for (const stage of PRODUCT_STAGES) {
    print(`  ${stage.padEnd(14)}${stageStatus(state, stage)}`);
  }
  const traces = traceRequirements(state);
  if (traces.length > 0) {
    print("Requirements");
    for (const entry of traces) {
      print(
        `  ${entry.requirement.id}  ${entry.status.padEnd(12)}${entry.requirement.title}`,
      );
    }
  }
  if (approvedRevision(state, "tasks")) {
    print("Tasks");
    for (const entry of taskProgress(state)) {
      const note = entry.evidenceOutdated ? " (evidence is out of date)" : "";
      print(
        `  ${entry.task.id}  ${entry.status.padEnd(12)}${entry.task.title}${note}`,
      );
    }
  }
  print("Next");
  for (const action of nextActions(state)) print(`  ${action}`);
}

export async function runCli(
  args: readonly string[],
  options: CliOptions = {},
): Promise<void> {
  const print = options.print ?? console.log;
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      idea: { type: "string" },
      feedback: { type: "string" },
      by: { type: "string" },
      decision: { type: "string" },
      note: { type: "string" },
      port: { type: "string" },
      confirm: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, directoryArgument, subject, file] = positionals;
  if (values.help || !command) {
    print(USAGE);
    return;
  }
  if (command === "serve") {
    const port = Number(values.port ?? "4170");
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new Error("--port must be between 1 and 65535.");
    }
    const workspace = await startWorkspace({
      directory: directoryArgument ?? "products",
      port,
    });
    print(`Workspace: ${workspace.url}  (stop with Ctrl+C)`);
    return;
  }
  const directory = required(directoryArgument, "directory");

  if (command === "init") {
    const state = createProduct(required(values.idea, "--idea"));
    await writeProduct(directory, state, null);
    printStatus(state, print);
    return;
  }

  const state = await readProduct(directory);
  const github = () =>
    options.github ?? createGitHubClientFromEnvironment(process.env);
  let updated: ProductState;
  switch (command) {
    case "status":
      printStatus(state, print);
      return;
    case "impact": {
      const impacts = analyzeImpact(state);
      if (impacts.length === 0) print("No approved stage is affected.");
      for (const impact of impacts) {
        print(
          `${impact.stage}: changed upstream ${impact.changes.join(", ")}; affected ${impact.affected.join(", ") || "none"}`,
        );
      }
      return;
    }
    case "prompt": {
      const prompt = buildStagePrompt(state, toStage(subject), {
        ...(values.feedback ? { feedback: values.feedback } : {}),
        designReferences: findDesignReferences(state),
      });
      print(`${prompt.system}\n\n${prompt.user}`);
      return;
    }
    case "quality": {
      const findings = reviewQuality(state, toStage(subject));
      if (findings.length === 0) print("No findings.");
      for (const { severity, code, subject: item, detail } of findings) {
        print(`${severity}  ${code}  ${item}${detail ? ` (${detail})` : ""}`);
      }
      return;
    }
    case "critique": {
      const stage = toStage(subject);
      const review = await (
        options.generator ?? createGeneratorFromEnvironment(process.env)
      ).generate(buildReviewPrompt(state, stage));
      updated = recordReview(
        state,
        stage,
        review.content,
        review.producedBy.name,
      );
      const { dimensions } = latestRevision(updated, stage)!.review!.result;
      for (const entry of dimensions) {
        print(`${entry.score}/5  ${entry.dimension}: ${entry.suggestion}`);
      }
      break;
    }
    case "connect": {
      updated = connectRepository(state, required(subject, "repository"));
      await github().checkRepository(updated.repository!);
      break;
    }
    case "issues": {
      if (!values.confirm) {
        for (const issue of draftIssues(state)) print(issue.title);
        print(
          `Nothing was sent. Add --confirm to publish these to ${state.repository ?? "a connected repository"}.`,
        );
        return;
      }
      const result = await github().syncIssues(state);
      print(
        `Created ${result.created}, updated ${result.updated}, closed ${result.closed}.`,
      );
      updated = recordIssues(state, result.issues);
      break;
    }
    case "check": {
      const taskId = required(subject, "task");
      const evidence = taskProgress(state).find(
        (entry) => entry.task.id === taskId,
      )?.evidence;
      if (!evidence) throw new Error(`${taskId} has no current evidence.`);
      if (!state.repository) {
        throw new Error("Connect a GitHub repository first.");
      }
      const check = await github().checkEvidence(
        state.repository,
        evidence.input,
      );
      print(JSON.stringify(check));
      updated = recordEvidenceCheck(state, evidence.id, check);
      break;
    }
    case "generate": {
      const stage = subject
        ? toStage(subject)
        : PRODUCT_STAGES.find((entry) =>
            ["missing", "out_of_date"].includes(stageStatus(state, entry)),
          );
      if (!stage) throw new Error("Every stage already has a revision.");
      updated = await generateStage(
        state,
        stage,
        options.generator ?? createGeneratorFromEnvironment(process.env),
        {
          ...(values.feedback ? { feedback: values.feedback } : {}),
          designReferences: findDesignReferences(state),
        },
      );
      break;
    }
    case "import": {
      const stage = toStage(subject);
      const source = required(file, "file");
      updated = proposeRevision(
        state,
        stage,
        parseStageReply(await readFile(source, "utf8")),
        { kind: "import", name: "file import" },
      );
      break;
    }
    case "approve":
      updated = approveStage(
        state,
        toStage(subject),
        required(values.by, "--by"),
      );
      break;
    case "rebase":
      updated = rebaseStage(state, toStage(subject));
      break;
    case "evidence":
      updated = submitEvidence(
        state,
        JSON.parse(await readFile(required(subject, "file"), "utf8")),
      );
      break;
    case "review": {
      const decision = values.decision;
      if (decision !== "accepted" && decision !== "rejected") {
        throw new Error("--decision must be accepted or rejected.");
      }
      updated = reviewTask(state, required(subject, "task"), {
        reviewedBy: required(values.by, "--by"),
        decision,
        note: required(values.note, "--note"),
      });
      break;
    }
    default:
      throw new Error(`Unknown command "${command}".\n\n${USAGE}`);
  }
  await writeProduct(directory, updated, state);
  printStatus(updated, print);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (existsSync(".env")) process.loadEnvFile(".env");
    await runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    if (error instanceof ProductLifecycleError) {
      for (const issue of error.issues) {
        console.error(`  ${issue.path}: ${issue.message}`);
      }
    }
    process.exitCode = 1;
  }
}
