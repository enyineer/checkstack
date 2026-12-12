#!/usr/bin/env bun
/**
 * Generates `exports-snapshot.json` at the root of every published
 * (non-private) `@checkstack/*` workspace package: each entry point of the
 * package's `exports` (or `main`) mapped to its exported names and their kind.
 *
 * The file ships inside the published package, so a third-party plugin's
 * installed host version carries its own export surface and
 * `checkstack-scripts compat` can verify the plugin's imports against it
 * (see docs: plugin distribution, "Compatibility check in CI").
 *
 * Modes:
 *   - default: write the snapshots (and remove stale ones).
 *   - --check: exit 1 when a committed snapshot differs from a fresh one
 *     (mirrors `generate:sdk:check` / `generate:docs-index:check`).
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateExportSnapshots } from "../core/scripts/src/export-snapshot/generate";
import { EXPORT_SNAPSHOT_FILE } from "../core/scripts/src/export-snapshot/schema";
import { discoverWorkspacePackages } from "./workspace-packages";

const ROOT = process.cwd();
const CHECK_ONLY = process.argv.includes("--check");

const workspace = await discoverWorkspacePackages(ROOT);
const { files, warnings } = generateExportSnapshots({
  packageDirs: workspace.map((pkg) => pkg.absDir),
});

for (const warning of warnings) console.warn(`warning: ${warning}`);

const expected = new Set(files.map((file) => file.file));
const stale = workspace
  .map((pkg) => path.join(pkg.absDir, EXPORT_SNAPSHOT_FILE))
  .filter((file) => existsSync(file) && !expected.has(file));

if (CHECK_ONLY) {
  const drifted = [
    ...files
      .filter(
        (file) =>
          !existsSync(file.file) || readFileSync(file.file, "utf8") !== file.content,
      )
      .map((file) => path.relative(ROOT, file.file)),
    ...stale.map((file) => `${path.relative(ROOT, file)} (stale)`),
  ];
  if (drifted.length > 0) {
    console.error("The package export snapshots are out of sync with the sources:");
    for (const entry of drifted) console.error(`   - ${entry}`);
    console.error(
      "\nRun `bun run generate:export-snapshots` and commit the change. The " +
        "snapshots ship in every package so plugin authors can run " +
        "`checkstack-scripts compat`.",
    );
    process.exit(1);
  }
  console.log(`Export snapshots are up to date (${files.length} packages).`);
} else {
  let written = 0;
  for (const file of files) {
    if (existsSync(file.file) && readFileSync(file.file, "utf8") === file.content) {
      continue;
    }
    writeFileSync(file.file, file.content, "utf8");
    written++;
  }
  for (const file of stale) rmSync(file);
  console.log(
    `Export snapshots: ${files.length} packages, ${written} written, ${stale.length} stale removed.`,
  );
}
