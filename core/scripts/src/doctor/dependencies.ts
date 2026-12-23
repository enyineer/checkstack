import fs from "node:fs";
import path from "node:path";
import {
  findExternalPluginViolations,
  type ExternalDependencyViolation,
  type ExternalViolationRule,
  type PackageManifest,
} from "./dependency-direction.logic";
import { readSourceFiles } from "./layering";
import type { DoctorFinding } from "./report";

/**
 * What the plugin brings to an instance. A dev dependency only runs on the
 * author's machine (a host to try the plugin against), so it is no coupling;
 * shipped code that imports one is found through {@link readImportSpecifiers}.
 */
const DEPENDENCY_SECTIONS = ["dependencies", "peerDependencies"] as const;

const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** A source file that is not part of what the plugin ships. */
const TEST_SOURCE = /\.(?:test|e2e|stories)\.tsx?$/;

/**
 * The module specifiers (`@acme/widget/backend`, `zod`) the package's shipped
 * sources import, without relative paths.
 */
function readImportSpecifiers({ dir }: { dir: string }): string[] {
  const specifiers = new Set<string>();
  for (const file of readSourceFiles({ dir })) {
    if (TEST_SOURCE.test(file.path)) continue;
    for (const match of file.source.matchAll(IMPORT_SPECIFIER)) {
      const specifier = match[1]!;
      if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
        specifiers.add(specifier);
      }
    }
  }
  return [...specifiers].toSorted();
}

/**
 * The package name and every runtime dependency of the package in `dir`,
 * plus its `checkstack.type` and the modules its sources import, or `undefined`
 * when it has no readable `package.json` with a name.
 */
export function readPackageManifest({
  dir,
}: {
  dir: string;
}): PackageManifest | undefined {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return undefined;
  const json = JSON.parse(fs.readFileSync(file, "utf8")) as {
    name?: unknown;
    checkstack?: { type?: unknown };
  } & Partial<Record<(typeof DEPENDENCY_SECTIONS)[number], Record<string, string>>>;
  if (typeof json.name !== "string") return undefined;
  const type = json.checkstack?.type;
  return {
    name: json.name,
    dependencies: DEPENDENCY_SECTIONS.flatMap((section) =>
      Object.keys(json[section] ?? {}),
    ),
    ...(typeof type === "string" ? { type } : {}),
    imports: readImportSpecifiers({ dir }),
  };
}

/** `@acme/widget/backend`: a part (entry point) of a single-package plugin. */
function isPluginPart({ specifier }: { specifier: string }): boolean {
  return /^@[^/]+\/[^/]+\/(?:backend|frontend)(?:\/|$)/.test(specifier);
}

/** `@acme/widget/backend` -> `@acme/widget`. */
function pluginPackageOf({ specifier }: { specifier: string }): string {
  return specifier.split("/").slice(0, 2).join("/");
}

const ADVICE: Readonly<
  Record<ExternalViolationRule, (args: { to: string }) => string>
> = {
  contract: () =>
    "A *-backend-api contract package must stay implementation-free: depend on backend-api, common and *-common packages only.",
  backend: ({ to }) =>
    isPluginPart({ specifier: to })
      ? `A plugin's backend must not import another plugin's backend (${to}). Depend on the other plugin's contract package (its *-backend-api: extension points, hooks, interfaces) or import ${pluginPackageOf({ specifier: to })}/common instead.`
      : `A plugin's *-backend must not depend on another plugin's *-backend. Depend on ${to.replace(/-backend$/, "-backend-api")} (its contract package: extension points, hooks, interfaces) or its *-common package instead.`,
  frontend: ({ to }) =>
    isPluginPart({ specifier: to })
      ? `A plugin's frontend must not import another plugin's frontend (${to}). Import ${pluginPackageOf({ specifier: to })}/common (slots, helpers, hooks over its contract) or fill a slot it renders instead.`
      : `A plugin's *-frontend must not depend on another plugin's *-frontend. Depend on ${to.replace(/-frontend$/, "-common")} (slots, helpers, hooks over its contract) or fill a slot it renders instead.`,
};

/**
 * Audit the dependency direction of the audited plugin packages: a contract
 * package depends on no `*-backend` / `*-frontend`, and a plugin's backend or
 * frontend depends on no other (non-platform) plugin's backend or frontend.
 * Classification is by package suffix and scope, so it applies to plugins
 * outside the monorepo.
 */
export function auditDependencyDirection({
  packages,
}: {
  packages: readonly PackageManifest[];
}): DoctorFinding[] {
  return findExternalPluginViolations({ packages }).map(
    (violation: ExternalDependencyViolation) => ({
      check: "dependency-direction",
      package: violation.from,
      message: `${violation.from} depends on ${violation.to}. ${ADVICE[violation.rule]({ to: violation.to })}`,
    }),
  );
}
