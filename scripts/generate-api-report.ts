#!/usr/bin/env bun
/**
 * Declaration-level API report of the plugin-facing packages (H1 of the 1.0
 * extensibility audit): `api-report/<package>.api.md`, one normalized
 * declaration per exported name of every package a plugin author compiles
 * against (`"checkstack": { "publicApi": true }`). The export snapshots
 * only record names; this records the SHAPE, so a changed slot context, a new
 * required option or a narrowed parameter shows up in review and can be
 * compared against the base branch.
 *
 *   bun run generate:api-report            write the reports
 *   bun run generate:api-report:check      fail when a committed report is stale
 *                                          (and compare against the base, see below)
 *
 * Base compare: `--base <git-ref>` compares the CURRENT sources against the
 * reports committed at <ref> (so a PR cannot hide a break by editing the
 * report). A removed entry point, a removed export or a changed declaration is
 * a finding, unless a pending changeset releases that package as a major.
 *
 * Findings are printed only while the base branch is before 1.0, and fail from
 * 1.0.0 on: the version of `@checkstack/release` at the base decides, so nobody
 * has to remember to switch it on. `--enforce` (or API_REPORT_ENFORCE=1) makes
 * them fail now, to see what a change would break.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import semver from "semver";
import {
  compareApi,
  describeChange,
  packagesReleasedAsMajor,
  type ApiChange,
} from "../core/scripts/src/api-report/compare";
import { generateApiReports } from "../core/scripts/src/api-report/generate";
import { parseApiReport } from "../core/scripts/src/api-report/format";
import { discoverWorkspacePackages } from "./workspace-packages";

const ROOT = process.cwd();
const REPORT_DIR = "api-report";
const CHECK = process.argv.includes("--check");
const FORCED =
  process.argv.includes("--enforce") || process.env.API_REPORT_ENFORCE === "1";
const baseIndex = process.argv.lastIndexOf("--base");
const BASE_REF = baseIndex === -1 ? undefined : process.argv[baseIndex + 1];

const workspace = await discoverWorkspacePackages(ROOT);
const reports = generateApiReports({
  packageDirs: workspace.map((pkg) => pkg.absDir),
  root: ROOT,
});
const reportDir = path.join(ROOT, REPORT_DIR);

function committed({ fileName }: { fileName: string }): string | undefined {
  const file = path.join(reportDir, fileName);
  return existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

function committedAtBase({ ref, fileName }: { ref: string; fileName: string }): string | undefined {
  const result = spawnSync("git", ["show", `${ref}:${REPORT_DIR}/${fileName}`], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return result.status === 0 ? result.stdout : undefined;
}

/** Whether the base branch promises a stable API: its release is 1.0.0 or later. */
function isStableAt({ ref }: { ref: string }): boolean {
  const result = spawnSync("git", ["show", `${ref}:core/release/package.json`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) return false;
  const { version } = JSON.parse(result.stdout) as { version: string };
  return semver.gte(version, "1.0.0");
}

const expected = new Set(reports.map((report) => report.fileName));
const stale = existsSync(reportDir)
  ? readdirSync(reportDir).filter((file) => file.endsWith(".api.md") && !expected.has(file))
  : [];

if (BASE_REF !== undefined) {
  // Compare the sources as they are NOW against the reports at the base.
  const majors = packagesReleasedAsMajor({
    changesets: readdirSync(path.join(ROOT, ".changeset"))
      .filter((file) => file.endsWith(".md") && file !== "README.md")
      .map((file) => readFileSync(path.join(ROOT, ".changeset", file), "utf8")),
  });
  const changes: ApiChange[] = [];
  let baseFiles = 0;
  for (const report of reports) {
    const baseText = committedAtBase({ ref: BASE_REF, fileName: report.fileName });
    if (baseText === undefined) continue; // a new package: additive
    baseFiles++;
    if (majors.has(report.packageName)) continue; // announced
    changes.push(
      ...compareApi({
        packageName: report.packageName,
        base: parseApiReport({ content: baseText }),
        current: parseApiReport({ content: report.content }),
      }),
    );
  }
  if (baseFiles === 0) {
    console.log(`API report base compare: ${BASE_REF} has no reports yet, nothing to compare.`);
    process.exit(0);
  }
  if (changes.length === 0) {
    console.log(`API report base compare vs ${BASE_REF}: no removed or changed exports (${baseFiles} packages).`);
    process.exit(0);
  }
  const enforce = FORCED || isStableAt({ ref: BASE_REF });
  const label = enforce ? "BREAKING" : "advisory";
  console.error(`API report base compare vs ${BASE_REF}: ${changes.length} removed or changed export(s) [${label}]:`);
  for (const change of changes) console.error(`   - ${describeChange({ change })}`);
  if (enforce) {
    console.error(
      "\nAfter 1.0 a removed or changed plugin-facing export is a breaking change: keep the old shape, or ship it as a new major with a BREAKING CHANGES changeset.",
    );
    process.exit(1);
  }
  console.error("\nAdvisory while the base is before 1.0 (pass --enforce to fail on these).");
  process.exit(0);
}

if (CHECK) {
  const drifted = [
    ...reports
      .filter((report) => committed({ fileName: report.fileName }) !== report.content)
      .map((report) => `${REPORT_DIR}/${report.fileName}`),
    ...stale.map((file) => `${REPORT_DIR}/${file} (stale)`),
  ];
  if (drifted.length > 0) {
    console.error("The API reports are out of sync with the sources:");
    for (const entry of drifted) console.error(`   - ${entry}`);
    console.error("\nRun `bun run generate:api-report` and commit the change.");
    process.exit(1);
  }
  console.log(`API reports are up to date (${reports.length} packages).`);
} else {
  mkdirSync(reportDir, { recursive: true });
  let written = 0;
  for (const report of reports) {
    if (committed({ fileName: report.fileName }) === report.content) continue;
    writeFileSync(path.join(reportDir, report.fileName), report.content, "utf8");
    written++;
  }
  for (const file of stale) rmSync(path.join(reportDir, file));
  console.log(`API reports: ${reports.length} packages, ${written} written, ${stale.length} stale removed.`);
}
