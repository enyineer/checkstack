#!/usr/bin/env bun
/**
 * Fails an image build whose `bun install` did not install everything.
 *
 * The Dockerfiles ignore the exit code of `bun install`, because it is not zero
 * when only an OPTIONAL package failed (cpu-features). A disk that ran full or a
 * lost download was ignored with it: the build passed and the image died at its
 * first start with "Cannot find package 'drizzle-orm'".
 *
 * Needs nothing but Bun, so it runs before anything is known to be installed.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

interface Manifest {
  workspaces?: string[];
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const readManifest = ({ dir }: { dir: string }): Manifest =>
  JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as Manifest;

/** The folder `name` resolves to from `dir`, the way Node looks it up. */
function resolvePackage({ dir, name }: { dir: string; name: string }): string | undefined {
  for (let at = dir; ; at = path.dirname(at)) {
    const candidate = path.join(at, "node_modules", name);
    if (existsSync(path.join(candidate, "package.json"))) return realpathSync(candidate);
    if (at === path.dirname(at)) return undefined;
  }
}

/** Every required package that is missing, as "package, needed by folder". */
export function findMissingDependencies({ root }: { root: string }): string[] {
  const start = realpathSync(root);
  const queue = [start];
  for (const pattern of readManifest({ dir: start }).workspaces ?? []) {
    for (const file of new Glob(`${pattern}/package.json`).scanSync({ cwd: start })) {
      if (!file.includes("node_modules")) queue.push(path.join(start, path.dirname(file)));
    }
  }
  const seen = new Set(queue);
  const missing: string[] = [];
  for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
    const { dependencies = {}, optionalDependencies = {} } = readManifest({ dir });
    for (const name of Object.keys(dependencies)) {
      if (name in optionalDependencies) continue;
      const found = resolvePackage({ dir, name });
      if (found === undefined) {
        missing.push(`${name}, needed by ${path.relative(start, dir) || "the root package"}`);
      } else if (!seen.has(found)) {
        seen.add(found);
        queue.push(found);
      }
    }
  }
  return missing.toSorted();
}

if (import.meta.main) {
  const missing = findMissingDependencies({ root: process.cwd() });
  if (missing.length > 0) {
    console.error(`bun install left out ${missing.length} required package(s):`);
    for (const line of missing.slice(0, 20)) console.error(`  ${line}`);
    console.error("Read its output above: a full disk and a failed download are the usual causes.");
    process.exit(1);
  }
  console.log("All required packages are installed.");
}
