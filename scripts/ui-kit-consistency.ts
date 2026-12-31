#!/usr/bin/env bun
/**
 * UI-kit consistency guard CLI. Scans every frontend package against the
 * ratchet baselines in `scripts/ui-kit-allowlist/<package>.json`.
 *
 *   bun run check:ui-kit            fail on a raised or stale count (default)
 *   bun run ui-kit:update           lower baselines to the real counts (never raises)
 *   bun run scripts/ui-kit-consistency.ts --init     write baselines from the tree (first generation only)
 *   bun run scripts/ui-kit-consistency.ts --summary  per-rule totals
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { z } from "zod";
import {
  baselineFromCounts,
  compareToBaseline,
  describeFailure,
  KIT_RULES,
  lowerBaseline,
  RULE_IDS,
  scanSource,
  TS_FILE_RULES,
  totalsPerRule,
  type Baseline,
  type PackageCounts,
  type RatchetFailure,
} from "./ui-kit-consistency.logic";

const ROOT = path.join(import.meta.dir, "..");
const ALLOWLIST_DIR = path.join(import.meta.dir, "ui-kit-allowlist");

const GLOBS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "core/frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  // The kit itself, for KIT_RULES only.
  "core/ui/src/**/*.tsx",
];
const SKIP = /\.(test|stories|guard\.test)\.tsx?$|\.d\.ts$|\/generated\/|node_modules/;

const BaselineSchema = z.record(z.string(), z.record(z.string(), z.number().int().positive()));

/** `core/auth-frontend/src/x.tsx` -> package `auth-frontend`, file `src/x.tsx`. */
export function splitPath({ file }: { file: string }): { pkg: string; rel: string } {
  const [, pkg = "", ...rest] = file.split("/");
  return { pkg, rel: rest.join("/") };
}

export function sourceFiles(): string[] {
  const files = new Set<string>();
  for (const pattern of GLOBS) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (!SKIP.test(file)) files.add(file);
    }
  }
  return [...files].toSorted();
}

/** Which rules a file is held to; `undefined` = all of them. */
export function rulesFor({ file }: { file: string }): readonly string[] | undefined {
  if (file.startsWith("core/ui/")) return KIT_RULES;
  return file.endsWith(".ts") ? TS_FILE_RULES : undefined;
}

export interface Scan {
  /** package -> rule -> file -> count */
  counts: Record<string, PackageCounts>;
  /** Violations with their lines, for reports: `file:line rule`. */
  locations: string[];
  allowProblems: string[];
}

export function scanTree(): Scan {
  const counts: Record<string, PackageCounts> = {};
  const locations: string[] = [];
  const allowProblems: string[] = [];
  for (const file of sourceFiles()) {
    const source = readFileSync(path.join(ROOT, file), "utf8");
    const result = scanSource({ source, onlyRules: rulesFor({ file }) });
    const { pkg, rel } = splitPath({ file });
    for (const [rule, count] of Object.entries(result.counts)) {
      ((counts[pkg] ??= {})[rule] ??= {})[rel] = count;
      for (const line of result.lines[rule] ?? []) locations.push(`${file}:${line} ${rule}`);
    }
    for (const problem of result.allowProblems) allowProblems.push(`${file}: ${problem}`);
  }
  return { counts, locations, allowProblems };
}

export function readBaselines({ dir = ALLOWLIST_DIR }: { dir?: string } = {}): Record<string, Baseline> {
  const baselines: Record<string, Baseline> = {};
  if (!existsSync(dir)) return baselines;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    baselines[name.replace(/\.json$/, "")] = BaselineSchema.parse(
      JSON.parse(readFileSync(path.join(dir, name), "utf8")),
    );
  }
  return baselines;
}

export function writeBaselines({
  next,
  dir = ALLOWLIST_DIR,
}: {
  next: Record<string, Baseline>;
  dir?: string;
}): void {
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    const pkg = name.replace(/\.json$/, "");
    if (name.endsWith(".json") && (!(pkg in next) || Object.keys(next[pkg] ?? {}).length === 0)) {
      rmSync(path.join(dir, name));
    }
  }
  for (const [pkg, baseline] of Object.entries(next)) {
    if (Object.keys(baseline).length === 0) continue;
    writeFileSync(path.join(dir, `${pkg}.json`), `${JSON.stringify(baseline, undefined, 2)}\n`);
  }
}

export interface TreeCheck {
  messages: string[];
  /** `package/file` of every raised count, to filter the location report. */
  raisedFiles: Set<string>;
  failures: Array<{ pkg: string; failure: RatchetFailure }>;
}

/** Failures of the whole tree against the committed baselines. */
export function checkTree({ scan, baselines }: { scan: Scan; baselines: Record<string, Baseline> }): TreeCheck {
  const messages: string[] = [...scan.allowProblems];
  const raisedFiles = new Set<string>();
  const all: TreeCheck["failures"] = [];
  for (const pkg of new Set([...Object.keys(baselines), ...Object.keys(scan.counts)])) {
    const failures = compareToBaseline({
      baseline: baselines[pkg] ?? {},
      actual: scan.counts[pkg] ?? {},
    });
    for (const failure of failures) {
      messages.push(`[${pkg}] ${describeFailure({ failure })}`);
      all.push({ pkg, failure });
      if (failure.kind === "raised") raisedFiles.add(`${pkg}/${failure.file}:${failure.rule}`);
    }
  }
  return { messages, raisedFiles, failures: all };
}

if (import.meta.main) {
  const args = new Set(process.argv.slice(2));
  const scan = scanTree();
  const baselines = readBaselines();

  if (args.has("--init")) {
    const next: Record<string, Baseline> = {};
    for (const [pkg, counts] of Object.entries(scan.counts)) next[pkg] = baselineFromCounts({ actual: counts });
    writeBaselines({ next });
    console.log(`Wrote baselines for ${Object.keys(next).length} package(s).`);
  } else if (args.has("--update")) {
    // A baseline only goes down: lower every stale entry, report every raised or new count.
    const raised = checkTree({ scan, baselines }).failures.filter(({ failure }) => failure.kind === "raised");
    const next: Record<string, Baseline> = {};
    for (const [pkg, baseline] of Object.entries(baselines)) {
      next[pkg] = lowerBaseline({ baseline, actual: scan.counts[pkg] ?? {} });
    }
    writeBaselines({ next });
    console.log("Baselines lowered to the real counts.");
    if (raised.length > 0) {
      console.error("Not updated (a baseline never rises; fix these or add a ui-kit-allow comment):");
      for (const { pkg, failure } of raised) console.error(`  - [${pkg}] ${describeFailure({ failure })}`);
      process.exitCode = 1;
    }
  } else if (args.has("--summary")) {
    const totals: Record<string, number> = {};
    for (const counts of Object.values(scan.counts)) {
      for (const [rule, total] of Object.entries(totalsPerRule({ counts }))) {
        totals[rule] = (totals[rule] ?? 0) + total;
      }
    }
    for (const rule of RULE_IDS) console.log(`${rule.padEnd(24)} ${totals[rule] ?? 0}`);
  } else {
    const { messages, raisedFiles } = checkTree({ scan, baselines });
    if (messages.length > 0) {
      console.error(`UI-kit consistency: ${messages.length} problem(s)\n`);
      for (const message of messages) console.error(`  - ${message}`);
      const where = scan.locations.filter((location) => {
        const [fileAndLine = "", rule = ""] = location.split(" ");
        const file = fileAndLine.replace(/:\d+$/, "");
        const { pkg, rel } = splitPath({ file });
        return raisedFiles.has(`${pkg}/${rel}:${rule}`);
      });
      if (where.length > 0) {
        console.error("\nWhere (file:line rule) for the files above:");
        for (const location of where) console.error(`  ${location}`);
      }
      process.exitCode = 1;
    } else {
      console.log("UI-kit consistency holds.");
    }
  }
}
