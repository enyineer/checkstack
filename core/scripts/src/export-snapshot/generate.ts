import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { resolveEntryPoints, surfacePackageJsonSchema } from "./entry-points";
import { extractExportSnapshots, serializeSnapshot } from "./extract";
import { EXPORT_SNAPSHOT_FILE } from "./schema";

export interface SnapshotFile {
  packageName: string;
  /** Absolute path of the `exports-snapshot.json` to write. */
  file: string;
  content: string;
}

export interface GenerateResult {
  files: SnapshotFile[];
  /** Entry points whose target does not exist (e.g. an unbuilt `dist`). */
  warnings: string[];
}

/**
 * Builds the export snapshot of every published (non-private) package that has
 * at least one resolvable code entry point. Private packages never ship, so they
 * get no snapshot.
 */
export function generateExportSnapshots({
  packageDirs,
}: {
  packageDirs: string[];
}): GenerateResult {
  const warnings: string[] = [];
  const candidates = [];
  for (const packageDir of packageDirs) {
    const jsonPath = path.join(packageDir, "package.json");
    const parsed = surfacePackageJsonSchema.safeParse(
      JSON.parse(readFileSync(jsonPath, "utf8")),
    );
    if (!parsed.success || parsed.data.private) continue;
    const resolved = resolveEntryPoints({
      packageJson: parsed.data,
      packageDir,
      fileExists: existsSync,
    });
    for (const miss of resolved.unresolved) {
      warnings.push(
        `${parsed.data.name}: entry "${miss.subpath}" -> ${miss.target} does not exist, skipped`,
      );
    }
    if (resolved.entries.length === 0 && resolved.patterns.length === 0) continue;
    candidates.push({ packageDir, name: parsed.data.name, resolved });
  }

  const snapshots = extractExportSnapshots({
    packages: candidates.map(({ name, resolved }) => ({
      name,
      hasExportsMap: resolved.hasExportsMap,
      entries: resolved.entries,
      patterns: resolved.patterns,
    })),
  });

  const files = candidates.map(({ packageDir, name }): SnapshotFile => {
    const snapshot = snapshots.get(name);
    if (!snapshot) throw new Error(`No snapshot extracted for ${name}`);
    return {
      packageName: name,
      file: path.join(packageDir, EXPORT_SNAPSHOT_FILE),
      content: serializeSnapshot({ snapshot }),
    };
  });
  return { files, warnings };
}
