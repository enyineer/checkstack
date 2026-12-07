#!/usr/bin/env bun
/**
 * Story coverage guard (CI). Every exported React component under
 * `core/ui/src/components` must be imported by a Storybook story in
 * `core/ui/stories/`, or be listed with a reason in
 * `core/ui/story-coverage-allowlist.json`. Allowlist entries that gained a
 * story (or no longer exist) also fail, so the list only shrinks.
 *
 * Run: `bun run check:story-coverage`.
 * Print the current gaps as allowlist JSON: `bun run check:story-coverage --print-missing`.
 */

import path from "node:path";
import { Glob } from "bun";
import {
  evaluateStoryCoverage,
  exportedComponents,
  formatStoryCoverage,
  storyCoverageAllowlistSchema,
  storyCoveredNames,
  type ComponentEntry,
} from "./check-story-coverage.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const UI_ROOT = path.join(ROOT, "core", "ui");
const ALLOWLIST_PATH = path.join(UI_ROOT, "story-coverage-allowlist.json");

const NON_COMPONENT_FILE = /(?:\.test|\.logic|\.stories)\.tsx?$/;

async function collectComponents(): Promise<ComponentEntry[]> {
  const entries: ComponentEntry[] = [];
  const glob = new Glob("src/components/**/*.tsx");
  for await (const relative of glob.scan({ cwd: UI_ROOT })) {
    if (NON_COMPONENT_FILE.test(relative)) continue;
    const absolute = path.join(UI_ROOT, relative);
    const names = exportedComponents({
      fileName: absolute,
      sourceText: await Bun.file(absolute).text(),
    });
    for (const name of names) {
      entries.push({ name, file: path.relative(ROOT, absolute) });
    }
  }
  return entries;
}

async function collectCoveredNames(): Promise<Set<string>> {
  const covered = new Set<string>();
  const glob = new Glob("stories/**/*.stories.{ts,tsx}");
  for await (const relative of glob.scan({ cwd: UI_ROOT })) {
    const absolute = path.join(UI_ROOT, relative);
    for (const name of storyCoveredNames({
      fileName: absolute,
      sourceText: await Bun.file(absolute).text(),
    })) {
      covered.add(name);
    }
  }
  return covered;
}

async function main(): Promise<void> {
  const [components, coveredNames] = await Promise.all([
    collectComponents(),
    collectCoveredNames(),
  ]);
  const file = Bun.file(ALLOWLIST_PATH);
  const allowlist = storyCoverageAllowlistSchema.parse(
    (await file.exists()) ? await file.json() : { components: {} },
  );

  const report = evaluateStoryCoverage({ components, coveredNames, allowlist });

  if (process.argv.includes("--print-missing")) {
    const missing = Object.fromEntries(
      report.missing.map((entry) => [entry.name, `TODO: reason (${entry.file})`]),
    );
    console.log(JSON.stringify(missing, undefined, 2));
    return;
  }

  const failed = report.missing.length > 0 || report.stale.length > 0;
  const log = failed ? console.error : console.log;
  for (const line of formatStoryCoverage({ report })) log(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
