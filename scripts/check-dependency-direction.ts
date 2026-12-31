#!/usr/bin/env bun
/**
 * Dependency-direction guard (CI). Fails when a platform package depends on a
 * domain package, a domain `*-frontend` / `*-backend` depends on another domain
 * `*-frontend` / `*-backend`, or a `*-backend-api` contract package depends on
 * an implementation (see `.claude/rules/dependencies.md` and
 * `core/scripts/src/doctor/dependency-direction.logic.ts` for the two lists).
 * The foundation packages (backend-api, frontend-api, common, ui) must not
 * depend on any domain package either.
 *
 * Run: `bun run check:dependency-direction`.
 */

import path from "node:path";
import { Glob } from "bun";
import {
  findClassificationConflicts,
  findContractViolations,
  findDependencyDirectionViolations,
  findDomainBackendViolations,
  findDomainFrontendViolations,
  findFoundationViolations,
  findUnclassifiedPlugins,
  formatContractViolations,
  formatDependencyViolations,
  formatDomainBackendViolations,
  formatDomainFrontendViolations,
  formatFoundationViolations,
  pluginStem,
  type PackageManifest,
} from "../core/scripts/src/doctor/dependency-direction.logic.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
] as const;

async function collectPackages(): Promise<
  Array<PackageManifest & { directory: string }>
> {
  const packages: Array<PackageManifest & { directory: string }> = [];
  for (const pattern of ["core/*/package.json", "plugins/*/package.json"]) {
    for await (const relative of new Glob(pattern).scan({ cwd: ROOT })) {
      const manifest = (await Bun.file(path.join(ROOT, relative)).json()) as {
        name?: string;
      } & Partial<Record<(typeof DEPENDENCY_SECTIONS)[number], Record<string, string>>>;
      if (!manifest.name) continue;
      const dependencies = DEPENDENCY_SECTIONS.flatMap((section) =>
        Object.keys(manifest[section] ?? {}),
      ).filter((name) => name.startsWith("@checkstack/"));
      packages.push({ name: manifest.name, dependencies, directory: path.dirname(relative) });
    }
  }
  return packages;
}

const allPackages = await collectPackages();
const corePackages = allPackages.filter((pkg) =>
  pkg.directory.startsWith("core/"),
);
const unclassified = findUnclassifiedPlugins({
  stems: corePackages.flatMap((pkg) => {
    const stem = pluginStem({ name: pkg.name });
    return stem === undefined ? [] : [stem];
  }),
});
if (unclassified.length > 0) {
  console.error(
    `Plugin(s) under core/ classified as neither platform nor domain: ${unclassified.join(", ")}. Add each to PLATFORM_PLUGINS or DOMAIN_PLUGINS in core/scripts/src/doctor/dependency-direction.logic.ts.`,
  );
  process.exit(1);
}

const conflicts = findClassificationConflicts();
if (conflicts.length > 0) {
  console.error(
    `Plugin(s) classified as both platform and domain: ${conflicts.join(", ")}`,
  );
  process.exit(1);
}

const violations = findDependencyDirectionViolations({ packages: allPackages });
console.log(formatDependencyViolations({ violations }));
const frontendViolations = findDomainFrontendViolations({ packages: allPackages });
console.log(formatDomainFrontendViolations({ violations: frontendViolations }));
const backendViolations = findDomainBackendViolations({ packages: allPackages });
console.log(formatDomainBackendViolations({ violations: backendViolations }));
const contractViolations = findContractViolations({ packages: allPackages });
console.log(formatContractViolations({ violations: contractViolations }));
const foundationViolations = findFoundationViolations({ packages: allPackages });
console.log(formatFoundationViolations({ violations: foundationViolations }));
if (
  violations.length > 0 ||
  foundationViolations.length > 0 ||
  frontendViolations.length > 0 ||
  backendViolations.length > 0 ||
  contractViolations.length > 0
) {
  process.exit(1);
}
