/**
 * Guard: the markers of a config schema (`x-secret` above all) are read through
 * ONE function, `readConfigMarkers` in `core/common/src/zod-config.ts`. A second
 * lookup, or a second registry, is how a field ends up a secret for the form and
 * plain text for the store.
 */
import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.join(import.meta.dir, "..");

it("only readConfigMarkers reads the config registry", () => {
  const hits: string[] = [];
  for (const file of new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync(ROOT)) {
    if (/\.test\.tsx?$|\/generated\//.test(file)) continue;
    const source = readFileSync(path.join(ROOT, file), "utf8");
    for (const _match of source.matchAll(/\bconfigRegistry\s*\.\s*(?:get|has)\s*\(/g)) {
      hits.push(file);
    }
  }
  expect(hits).toEqual(["core/common/src/zod-config.ts"]);
});
