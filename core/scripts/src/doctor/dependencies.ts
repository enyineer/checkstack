import fs from "node:fs";
import path from "node:path";
import {
  findExternalPluginViolations,
  type ExternalDependencyViolation,
  type ExternalViolationRule,
  type PackageManifest,
} from "./dependency-direction.logic";
import type { DoctorFinding } from "./report";

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
] as const;

/**
 * The package name and every dependency (all sections) of the package in `dir`,
 * or `undefined` when it has no readable `package.json` with a name.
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
  } & Partial<Record<(typeof DEPENDENCY_SECTIONS)[number], Record<string, string>>>;
  if (typeof json.name !== "string") return undefined;
  return {
    name: json.name,
    dependencies: DEPENDENCY_SECTIONS.flatMap((section) =>
      Object.keys(json[section] ?? {}),
    ),
  };
}

const ADVICE: Readonly<
  Record<ExternalViolationRule, (args: { to: string }) => string>
> = {
  contract: () =>
    "A *-backend-api contract package must stay implementation-free: depend on backend-api, common and *-common packages only.",
  backend: ({ to }) =>
    `A plugin's *-backend must not depend on another plugin's *-backend. Depend on ${to.replace(/-backend$/, "-backend-api")} (its contract package: extension points, hooks, interfaces) or its *-common package instead.`,
  frontend: ({ to }) =>
    `A plugin's *-frontend must not depend on another plugin's *-frontend. Depend on ${to.replace(/-frontend$/, "-common")} (slots, helpers, hooks over its contract) or fill a slot it renders instead.`,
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
