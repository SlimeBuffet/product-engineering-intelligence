import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import type { ProductStage, ProductState } from "@pei/contracts";
import {
  analyzeImpact,
  approvedRevision,
  approveStage,
  createProduct,
  generateStage,
  nextActions,
  PRODUCT_STAGES,
  ProductLifecycleError,
  proposeRevision,
  rebaseStage,
  reviewTask,
  stageStatus,
  submitEvidence,
  taskProgress,
  traceRequirements,
  type StageGenerator,
} from "@pei/domain";

import { createGeneratorFromEnvironment } from "./generator.js";
import { readProduct, writeProduct } from "./store.js";

const USAGE = `Usage: npm run pei -- <command> <directory> [options]

  init <directory> --idea "<product idea>"
  generate <directory> [stage] [--feedback "<changes>"]
  import <directory> <stage> <file.json>
  approve <directory> <stage> --by <name>
  rebase <directory> <stage>
  impact <directory>
  evidence <directory> <file.json>
  review <directory> <task> --by <name> --decision accepted|rejected --note "<why>"
  status <directory>

Stages: ${PRODUCT_STAGES.join(", ")}`;

export interface CliOptions {
  print?: (line: string) => void;
  /** Injected in tests; otherwise configured from the environment. */
  generator?: StageGenerator;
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
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, directoryArgument, subject, file] = positionals;
  if (values.help || !command) {
    print(USAGE);
    return;
  }
  const directory = required(directoryArgument, "directory");

  if (command === "init") {
    const state = createProduct(required(values.idea, "--idea"));
    await writeProduct(directory, state, { create: true });
    printStatus(state, print);
    return;
  }

  const state = await readProduct(directory);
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
        values.feedback ? { feedback: values.feedback } : {},
      );
      break;
    }
    case "import": {
      const stage = toStage(subject);
      const source = required(file, "file");
      updated = proposeRevision(
        state,
        stage,
        JSON.parse(await readFile(source, "utf8")),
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
  await writeProduct(directory, updated);
  printStatus(updated, print);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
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
