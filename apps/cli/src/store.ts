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
  /^(?:[1-4]-[a-z-]+\.md|traceability\.md|github-issues\.json|tasks\/TASK-\d{3}\.md|proposals\/[a-z]+\.md)$/;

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

/** Writes the state atomically, then refreshes the documents derived from it. */
export async function writeProduct(
  directory: string,
  state: ProductState,
  options: { create?: boolean } = {},
): Promise<void> {
  await mkdir(directory, { recursive: true });
  const target = path.join(directory, STATE_FILE);
  const source = `${JSON.stringify(state, null, 2)}\n`;
  if (options.create) {
    try {
      await writeFile(target, source, { flag: "wx" });
    } catch (error) {
      if (!hasCode(error, "EEXIST")) throw error;
      throw new Error(`${directory} already contains a product.`);
    }
  } else {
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
