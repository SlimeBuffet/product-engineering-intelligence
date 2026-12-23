import { createHash } from "node:crypto";

import type {
  ArtifactRevision,
  ProductStage,
  ProductStageContent,
  ProductState,
} from "@pei/contracts";

export const PRODUCT_STAGES = [
  "discovery",
  "prd",
  "ux",
  "architecture",
  "tasks",
] as const satisfies readonly ProductStage[];

/** Approved upstream stages each stage is derived from. */
export const STAGE_SOURCES: Readonly<
  Record<ProductStage, readonly ProductStage[]>
> = {
  discovery: [],
  prd: ["discovery"],
  ux: ["prd"],
  architecture: ["prd", "ux"],
  tasks: ["prd", "ux", "architecture"],
};

export interface ProductIssue {
  path: string;
  message: string;
}

export type ProductLifecycleErrorCode =
  "NOT_FOUND" | "CONFLICT" | "INVALID_INPUT";

export class ProductLifecycleError extends Error {
  readonly code: ProductLifecycleErrorCode;
  readonly statusCode: number;
  readonly issues: readonly ProductIssue[];

  constructor(
    code: ProductLifecycleErrorCode,
    message: string,
    issues: readonly ProductIssue[] = [],
  ) {
    super(message);
    this.name = "ProductLifecycleError";
    this.code = code;
    this.statusCode =
      code === "NOT_FOUND" ? 404 : code === "INVALID_INPUT" ? 400 : 409;
    this.issues = issues;
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => [key, canonicalize(entry)]),
  );
}

/** Key-order-independent SHA-256 of a JSON value. */
export function hashContent(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(value)))
    .digest("hex");
}

export type StageRevision<S extends ProductStage> = Omit<
  ArtifactRevision,
  "content" | "stage"
> & { stage: S; content: ProductStageContent[S] };

export function findRevision<S extends ProductStage>(
  state: ProductState,
  stage: S,
  matches: (revision: ArtifactRevision) => boolean = () => true,
): StageRevision<S> | undefined {
  // Content was validated against the stage schema when it entered the state.
  return state.revisions
    .filter((revision) => revision.stage === stage && matches(revision))
    .at(-1) as StageRevision<S> | undefined;
}

export const latestRevision = <S extends ProductStage>(
  state: ProductState,
  stage: S,
) => findRevision(state, stage);

export const approvedRevision = <S extends ProductStage>(
  state: ProductState,
  stage: S,
) => findRevision(state, stage, (revision) => Boolean(revision.approval));

/** True when a revision was derived from anything but the current baselines. */
export function isStale(
  state: ProductState,
  revision: Pick<ArtifactRevision, "sources">,
): boolean {
  return revision.sources.some((source) => {
    const current = approvedRevision(state, source.stage);
    return (
      !current ||
      current.contentHash !== source.contentHash ||
      isStale(state, current)
    );
  });
}

export interface StageItem {
  id: string;
  refs: readonly string[];
  value: unknown;
}

/** Identified items in a stage and the upstream identifiers they rely on. */
export function stageItems<S extends ProductStage>(
  stage: S,
  content: ProductStageContent[S],
): StageItem[] {
  const all = content as ProductStageContent[ProductStage];
  const items: StageItem[] = [];
  for (const collection of Object.values(all)) {
    if (!Array.isArray(collection)) continue;
    for (const value of collection as Record<string, unknown>[]) {
      if (typeof value?.["id"] !== "string") continue;
      items.push({
        id: value["id"],
        value,
        refs: [
          ...((value["requirementIds"] as string[] | undefined) ?? []),
          ...((value["designRefs"] as string[] | undefined) ?? []),
          ...(typeof value["userId"] === "string" ? [value["userId"]] : []),
        ],
      });
    }
  }
  return items;
}
