import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  resolveEntryPoints,
  surfacePackageJsonSchema,
} from "../export-snapshot/entry-points";
import { extractApiReports } from "./extract";
import { serializeApiReport } from "./format";

/** The foundation packages every plugin compiles against, beyond the suffix rule. */
const FOUNDATION_REPORTED = new Set([
  "@checkstack/frontend-api",
  "@checkstack/backend-api",
  "@checkstack/common",
  "@checkstack/ui",
]);

/**
 * Plugin-facing packages: the foundation packages plus every `*-common` (its
 * contracts, schemas, slots) and every `*-backend-api` (extension points).
 */
export function isPluginFacingPackage({ name }: { name: string }): boolean {
  return (
    FOUNDATION_REPORTED.has(name) ||
    /^@checkstack\/.+-(common|backend-api)$/.test(name)
  );
}

/** `@checkstack/catalog-common` -> `catalog-common.api.md`. */
export function reportFileName({ packageName }: { packageName: string }): string {
  return `${packageName.replace("@checkstack/", "")}.api.md`;
}

export interface ApiReportFile {
  packageName: string;
  /** Repo-relative file name inside the report directory. */
  fileName: string;
  content: string;
}

export function generateApiReports({
  packageDirs,
  root,
}: {
  packageDirs: string[];
  root: string;
}): ApiReportFile[] {
  const candidates = [];
  for (const packageDir of packageDirs) {
    const parsed = surfacePackageJsonSchema.safeParse(
      JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")),
    );
    if (!parsed.success || parsed.data.private) continue;
    if (!isPluginFacingPackage({ name: parsed.data.name })) continue;
    const resolved = resolveEntryPoints({
      packageJson: parsed.data,
      packageDir,
      fileExists: existsSync,
    });
    if (resolved.entries.length === 0) continue;
    candidates.push({ name: parsed.data.name, entries: resolved.entries });
  }
  const reports = extractApiReports({ packages: candidates, root });
  return candidates
    .map(({ name }) => ({
      packageName: name,
      fileName: reportFileName({ packageName: name }),
      content: serializeApiReport({
        packageName: name,
        api: reports.get(name) ?? {},
      }),
    }))
    .toSorted((a, b) => (a.fileName < b.fileName ? -1 : 1));
}
