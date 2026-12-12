/**
 * Regenerate the Porcelain token block in `src/themes.css` from
 * `src/tokens/porcelain.ts` (the single source of the colour values).
 *
 *   bun run --filter '@checkstack/ui' generate:tokens
 *
 * `porcelain.test.ts` fails when the checked-in block drifts.
 */
import fs from "node:fs";
import path from "node:path";
import { replaceGeneratedRegion } from "../src/tokens/porcelain";

const themesPath = path.join(import.meta.dir, "..", "src", "themes.css");
const current = fs.readFileSync(themesPath, "utf8");
const next = replaceGeneratedRegion({ css: current });
if (next === current) {
  console.log("themes.css tokens are up to date");
} else {
  fs.writeFileSync(themesPath, next);
  console.log("themes.css tokens regenerated");
}
