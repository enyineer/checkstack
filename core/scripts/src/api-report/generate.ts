import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  resolveEntryPoints,
  surfacePackageJsonSchema,
  type SurfacePackageJson,
} from "../export-snapshot/entry-points";
import { extractApiReports, type ApiReportPackage } from "./extract";
import { serializeApiReport } from "./format";

/**
 * Whether plugin authors compile against the package:
 * `"checkstack": { "publicApi": true }` in its `package.json`. The package says
 * it itself, so a new one is not missed because its name fits no pattern
 * (`scripts/published-packages.test.ts` requires the field).
 */
export function isPublicApiPackage({ pkg }: { pkg: SurfacePackageJson }): boolean {
  return pkg.checkstack?.publicApi === true;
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

/**
 * `./host` and everything below it: what the platform's own packages share. It
 * carries no promise to plugin authors, so it is not part of the public API
 * (`scripts/public-surface.test.ts` keeps plugins out of it).
 */
export function isHostEntry({ subpath }: { subpath: string }): boolean {
  return subpath === "./host" || subpath.startsWith("./host/");
}

/** The plugin-facing packages among `packageDirs`, with their public entry files. */
export function publicApiPackages({
  packageDirs,
}: {
  packageDirs: string[];
}): ApiReportPackage[] {
  const candidates: ApiReportPackage[] = [];
  for (const packageDir of packageDirs) {
    const parsed = surfacePackageJsonSchema.safeParse(
      JSON.parse(readFileSync(path.join(packageDir, "package.json"), "utf8")),
    );
    if (!parsed.success || parsed.data.private) continue;
    if (!isPublicApiPackage({ pkg: parsed.data })) continue;
    const resolved = resolveEntryPoints({
      packageJson: parsed.data,
      packageDir,
      fileExists: existsSync,
    });
    const entries = resolved.entries.filter((entry) => !isHostEntry(entry));
    if (entries.length === 0) continue;
    candidates.push({ name: parsed.data.name, entries });
  }
  return candidates;
}

export function generateApiReports({
  packageDirs,
  root,
}: {
  packageDirs: string[];
  root: string;
}): ApiReportFile[] {
  const candidates = publicApiPackages({ packageDirs });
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
