import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import type { ProductState } from "@pei/contracts";
import { compileDocuments, loadProduct } from "@pei/domain";

const STATE_FILE = "product.json";
const OUTPUT_DIRECTORY = "output";
const GENERATED_FILE =
  /^(?:DESIGN\.md|AGENTS\.md|[1-4]-[a-z-]+\.md|traceability\.md|github-issues\.json|tasks\/TASK-\d{3}\.md|proposals\/[a-z]+\.md)$/;

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export async function readProduct(directory: string): Promise<ProductState> {
  let source: string;
  try {
    source = await readFile(path.join(directory, STATE_FILE), "utf8");
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
    throw new Error(`No product in ${directory}. Run the init command first.`);
  }
  return loadProduct(JSON.parse(source));
}

/**
 * Accepts a reply pasted from an AI chat: the JSON alone, or inside one
 * Markdown fence. Anything else is rejected rather than guessed at.
 */
export function parseStageReply(reply: string): unknown {
  const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(reply);
  try {
    return JSON.parse(fenced?.[1] ?? reply);
  } catch (error) {
    throw new Error("The reply is not one complete JSON object.", {
      cause: error,
    });
  }
}

/** Screens from an external designer. They survive document refreshes. */
export const screenFile = (
  directory: string,
  screenId: string,
  extension: "img" | "html",
) => path.join(directory, "screens", `${screenId}.${extension}`);

export async function writeScreen(
  directory: string,
  screenId: string,
  screen: { image: Uint8Array; html: string },
): Promise<void> {
  await mkdir(path.join(directory, "screens"), { recursive: true });
  await writeFile(screenFile(directory, screenId, "img"), screen.image);
  await writeFile(screenFile(directory, screenId, "html"), screen.html);
}

/** Writes the state atomically, then refreshes the documents derived from it. */
export async function writeProduct(
  directory: string,
  state: ProductState,
  previous: ProductState | null,
): Promise<void> {
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, STATE_FILE);
  const source = `${JSON.stringify(state, null, 2)}\n`;
  if (previous === null) {
    try {
      await writeFile(target, source, { flag: "wx" });
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      throw new Error(`${directory} already contains a product.`);
    }
  } else {
    const stored: unknown = JSON.parse(await readFile(target, "utf8"));
    if (JSON.stringify(stored) !== JSON.stringify(previous)) {
      throw new Error(
        "The product was changed by another command. Run this one again.",
      );
    }
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, source);
    await rename(temporary, target);
  }

  const output = path.join(directory, OUTPUT_DIRECTORY);
  const files = compileDocuments(state);
  await mkdir(output, { recursive: true });
  for (const entry of await readdir(output, { recursive: true })) {
    const name = entry.split(path.sep).join("/");
    if (GENERATED_FILE.test(name) && !files.has(name)) {
      await rm(path.join(output, entry));
    }
  }
  for (const [name, content] of files) {
    const file = path.join(output, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
}
