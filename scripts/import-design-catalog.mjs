// Rebuilds apps/cli/catalog/design-catalog.json from a checkout of
// https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT).
// Usage: node scripts/import-design-catalog.mjs <checkout> <commit>
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { contrastRatio } from "../packages/domain/dist/index.js";

const [checkout, commit] = process.argv.slice(2);
if (!checkout || !/^[0-9a-f]{40}$/.test(commit ?? "")) {
  throw new Error("Pass the checkout directory and its 40-character commit.");
}

function parseCsv(source) {
  const rows = [[""]];
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const row = rows.at(-1);
    if (quoted) {
      if (char !== '"') row[row.length - 1] += char;
      else if (source[index + 1] === '"')
        row[row.length - 1] += source[++index];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") row.push("");
    else if (char === "\n") rows.push([""]);
    else if (char !== "\r") row[row.length - 1] += char;
  }
  const [head, ...body] = rows.filter((row) => row.length > 1);
  const names = head.map((name) => name.replace(/^\uFEFF/, "").trim());
  return body.map((row) =>
    Object.fromEntries(names.map((name, index) => [name, row[index]?.trim()])),
  );
}

const read = async (name) =>
  parseCsv(
    await readFile(
      path.join(checkout, "src/ui-ux-pro-max/data", `${name}.csv`),
      "utf8",
    ),
  );
const by = (rows, key) => new Map(rows.map((row) => [row[key], row]));

const colors = by(await read("colors"), "Product Type");
const reasoning = by(await read("ui-reasoning"), "UI_Category");
const PALETTE = {
  primary: "Primary",
  onPrimary: "On Primary",
  accent: "Accent",
  onAccent: "On Accent",
  background: "Background",
  foreground: "Foreground",
  card: "Card",
  muted: "Muted Foreground",
  border: "Border",
  destructive: "Destructive",
};
let droppedPalettes = 0;
const products = (await read("products")).map((product) => {
  const type = product["Product Type"];
  const color = colors.get(type);
  const reason = reasoning.get(type);
  const palette = Object.fromEntries(
    Object.entries(PALETTE).map(([name, column]) => [name, color[column]]),
  );
  // Keep only palettes whose text pairs pass WCAG AA by our own measurement.
  const readable = [
    [palette.foreground, palette.background],
    [palette.muted, palette.background],
    [palette.onPrimary, palette.primary],
    [palette.onAccent, palette.accent],
  ].every(([text, surface]) => contrastRatio(text, surface) >= 4.5);
  if (!readable) droppedPalettes += 1;
  return {
    type,
    keywords: product.Keywords,
    considerations: product["Key Considerations"],
    colorFocus: product["Color Palette Focus"],
    typographyMood: reason.Typography_Mood,
    avoid: reason.Anti_Patterns,
    ...(readable ? { palette } : {}),
  };
});
const typography = (await read("typography")).map((row) => ({
  name: row["Font Pairing Name"],
  heading: row["Heading Font"],
  body: row["Body Font"],
  mood: row["Mood/Style Keywords"],
  bestFor: row["Best For"],
}));
const guidelines = (await read("ux-guidelines"))
  .filter((row) => ["Critical", "High"].includes(row.Severity))
  .filter((row) => ["All", "Web", "Mobile"].includes(row.Platform))
  .map((row) => ({
    topic: row.Category,
    issue: row.Issue,
    do: row.Do,
    avoid: row["Don't"],
  }));

await writeFile(
  new URL("../apps/cli/catalog/design-catalog.json", import.meta.url),
  `${JSON.stringify(
    {
      source: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
      commit,
      license: "MIT, Copyright (c) 2024 Next Level Builder",
      products,
      typography,
      guidelines,
    },
    null,
    1,
  )}\n`,
);
console.log(
  `${products.length} products (${droppedPalettes} palettes dropped for low contrast), ${typography.length} font pairs, ${guidelines.length} guidelines.`,
);
