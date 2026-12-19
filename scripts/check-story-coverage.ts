#!/usr/bin/env bun
/**
 * Story coverage guard (CI). Every exported React component under
 * `core/ui/src/components` must be imported by a Storybook story in
 * `core/ui/stories/`. There is no allowlist.
 *
 * Run: `bun run check:story-coverage`.
 */

import path from "node:path";
import { Glob } from "bun";
import {
  evaluateStoryCoverage,
  exportedComponents,
  formatStoryCoverage,
  storyCoveredNames,
  type ComponentEntry,
} from "./check-story-coverage.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const UI_ROOT = path.join(ROOT, "core", "ui");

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
  const report = evaluateStoryCoverage({ components, coveredNames });

  const failed = report.missing.length > 0;
  const log = failed ? console.error : console.log;
  for (const line of formatStoryCoverage({ report })) log(line);
  if (failed) process.exit(1);
}

if (import.meta.main) {
  await main();
}
