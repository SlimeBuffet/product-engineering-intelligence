import { readFileSync } from "node:fs";

import type { ProductState } from "@pei/contracts";
import { latestRevision } from "@pei/domain";

interface CatalogProduct {
  type: string;
  keywords: string;
  [detail: string]: unknown;
}
interface FontPair {
  name: string;
  heading: string;
  body: string;
  mood: string;
  bestFor: string;
}
interface Guideline {
  topic: string;
  issue: string;
  do: string;
  avoid: string;
}
interface Catalog {
  products: CatalogProduct[];
  typography: FontPair[];
  guidelines: Guideline[];
}

let cached: Catalog | undefined;
const catalog = () =>
  (cached ??= JSON.parse(
    readFileSync(
      new URL("../catalog/design-catalog.json", import.meta.url),
      "utf8",
    ),
  ) as Catalog);

const COMMON = new Set([
  "app",
  "and",
  "the",
  "for",
  "web",
  "online",
  "product",
]);
const words = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter(
      (word) => !COMMON.has(word),
    ),
  );

function best<T>(
  items: readonly T[],
  query: ReadonlySet<string>,
  fields: (item: T) => readonly [string, number][],
  count: number,
): T[] {
  return items
    .map((item) => ({
      item,
      score: fields(item).reduce((total, [text, weight]) => {
        const found = words(text);
        return (
          total + [...query].filter((word) => found.has(word)).length * weight
        );
      }, 0),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, count)
    .map((entry) => entry.item);
}

/** Patterns for similar products, found by the discovery's design keywords. */
export function findDesignReferences(state: ProductState) {
  const discovery = latestRevision(state, "discovery")?.content;
  const query = words(
    (discovery?.designKeywords ?? [state.idea, discovery?.summary ?? ""]).join(
      " ",
    ),
  );
  const { products, typography, guidelines } = catalog();
  const similar = best(
    products,
    query,
    (item) => [
      [item.type, 3],
      [item.keywords, 1],
    ],
    3,
  );
  const moods = words(similar.map((item) => item["typographyMood"]).join(" "));
  const topics = query.has("map") || query.has("maps") ? [] : ["Maps"];
  return {
    similarProducts: similar,
    fontPairs: best(
      typography,
      new Set([...query, ...moods]),
      (item) => [
        [item.bestFor, 2],
        [item.mood, 1],
      ],
      4,
    ),
    guidelines: guidelines
      .filter((item) => !topics.includes(item.topic))
      .map((item) => ({ issue: item.issue, do: item.do, avoid: item.avoid })),
  };
}
