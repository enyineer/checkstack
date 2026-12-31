#!/usr/bin/env bun
/**
 * Writes the README of every published package that plugin authors or operators
 * meet on npm and that has none written by hand.
 *
 *   bun run generate:package-readmes          write them
 *   bun run generate:package-readmes:check    fail when one is missing or stale
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { resolveEntryPoints } from "../core/scripts/src/export-snapshot/entry-points";
import {
  GENERATED_MARKER,
  renderReadme,
  type ReadmePackage,
} from "./generate-package-readmes.logic";
import { discoverWorkspacePackages } from "./workspace-packages";

const ROOT = path.resolve(import.meta.dirname, "..");
const CATALOG = path.join(
  ROOT,
  "docs/src/content/docs/developer-guide/reference/extension-catalog",
);
const CHECK_ONLY = process.argv.includes("--check");

const Manifest = z.object({
  name: z.string(),
  private: z.boolean().optional(),
  description: z.string().optional(),
  main: z.string().optional(),
  types: z.string().optional(),
  exports: z.unknown().optional(),
  bin: z.union([z.string(), z.record(z.string(), z.string())]).optional(),
  checkstack: z
    .object({ type: z.string().optional(), publicApi: z.boolean().optional() })
    .optional(),
});

const problems: string[] = [];
let written = 0;
let total = 0;

for (const { absDir } of await discoverWorkspacePackages(ROOT)) {
  const manifest = Manifest.parse(
    JSON.parse(readFileSync(path.join(absDir, "package.json"), "utf8")),
  );
  const { name, checkstack } = manifest;
  // Runtime plugins arrive with the image; nobody picks them from npm.
  if (manifest.private || checkstack?.publicApi === undefined) continue;
  const file = path.join(absDir, "README.md");
  const relative = path.relative(ROOT, file);
  const current = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  total += 1;
  if (current !== undefined && !current.startsWith(GENERATED_MARKER)) continue;
  if (!manifest.description) {
    problems.push(`${relative}: package.json has no \`description\` to write it from`);
    continue;
  }
  const catalogPage = name.replace("@checkstack/", "").replace(/-(?:common|frontend)$/, "");
  const pkg: ReadmePackage = {
    name,
    description: manifest.description,
    type: checkstack.type ?? "",
    publicApi: checkstack.publicApi,
    entryPoints: resolveEntryPoints({
      packageJson: manifest,
      packageDir: absDir,
      fileExists: existsSync,
    }).entries.map(({ subpath }) => (subpath === "." ? name : `${name}${subpath.slice(1)}`)),
    bins:
      typeof manifest.bin === "object"
        ? Object.keys(manifest.bin)
        : manifest.bin
          ? [name]
          : [],
    ...(existsSync(path.join(CATALOG, `${catalogPage}.md`)) ? { catalogPage } : {}),
  };
  const content = renderReadme({ pkg });
  if (content === current) continue;
  if (CHECK_ONLY) problems.push(`${relative} is ${current === undefined ? "missing" : "stale"}`);
  else writeFileSync(file, content);
  written += 1;
}

if (problems.length > 0) {
  console.error(`Package READMEs:\n${problems.map((problem) => `   - ${problem}`).join("\n")}`);
  console.error("\nRun `bun run generate:package-readmes` and commit the change.");
  process.exit(1);
}
console.log(`Package READMEs: ${total} packages, ${CHECK_ONLY ? "all up to date" : `${written} written`}.`);
