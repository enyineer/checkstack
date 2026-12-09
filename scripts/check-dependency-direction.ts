#!/usr/bin/env bun
/**
 * Dependency-direction guard (CI). Fails when a platform package depends on a
 * domain package (see `.claude/rules/dependencies.md` and
 * `scripts/check-dependency-direction.logic.ts` for the two lists).
 *
 * Run: `bun run check:dependency-direction`.
 */

import path from "node:path";
import { Glob } from "bun";
import {
  findClassificationConflicts,
  findDependencyDirectionViolations,
  formatDependencyViolations,
  type PackageManifest,
} from "./check-dependency-direction.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
] as const;

async function collectPackages(): Promise<PackageManifest[]> {
  const packages: PackageManifest[] = [];
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for await (const relative of new Glob(pattern).scan({ cwd: ROOT })) {
      const manifest = (await Bun.file(path.join(ROOT, relative)).json()) as {
        name?: string;
      } & Partial<Record<(typeof DEPENDENCY_SECTIONS)[number], Record<string, string>>>;
      if (!manifest.name) continue;
      const dependencies = DEPENDENCY_SECTIONS.flatMap((section) =>
        Object.keys(manifest[section] ?? {}),
      ).filter((name) => name.startsWith("@checkstack/"));
      packages.push({ name: manifest.name, dependencies });
    }
  }
  return packages;
}

const conflicts = findClassificationConflicts();
if (conflicts.length > 0) {
  console.error(
    `Plugin(s) classified as both platform and domain: ${conflicts.join(", ")}`,
  );
  process.exit(1);
}

const violations = findDependencyDirectionViolations({
  packages: await collectPackages(),
});
console.log(formatDependencyViolations({ violations }));
if (violations.length > 0) process.exit(1);
