import path from "node:path";
import { z } from "zod";

/** The slice of a `package.json` the export surface cares about. */
export const surfacePackageJsonSchema = z.object({
  name: z.string(),
  private: z.boolean().optional(),
  main: z.string().optional(),
  types: z.string().optional(),
  exports: z.unknown().optional(),
  checkstack: z.object({ publicApi: z.boolean().optional() }).optional(),
});

export type SurfacePackageJson = z.infer<typeof surfacePackageJsonSchema>;

export interface ResolvedEntryPoint {
  /** `"."` or `"./code-editor"`. */
  subpath: string;
  /** Absolute path of the source file the subpath resolves to. */
  file: string;
}

export interface ResolvedEntryPoints {
  hasExportsMap: boolean;
  entries: ResolvedEntryPoint[];
  /** Wildcard subpath patterns, e.g. `"./src/*"`. */
  patterns: string[];
  /** Subpaths whose target file could not be found (e.g. a not-yet-built `dist`). */
  unresolved: { subpath: string; target: string }[];
}

const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const CONDITION_ORDER = ["types", "import", "default", "require", "bun", "node"];

/** Picks a concrete file target out of a (possibly nested) conditions value. */
function pickTarget({ value }: { value: unknown }): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const picked = pickTarget({ value: item });
      if (picked) return picked;
    }
    return undefined;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const condition of CONDITION_ORDER) {
      if (condition in record) {
        const picked = pickTarget({ value: record[condition] });
        if (picked) return picked;
      }
    }
  }
  return undefined;
}

/**
 * Resolves the entry points of a package from its `exports` map (or `main` /
 * `types` when there is none) to source files.
 *
 * `types` conditions win over `import`, so a package that points `types` at a
 * `.d.ts` is described by its declarations. Non-code targets (`./package.json`,
 * css) are not entry points. A wildcard subpath is returned as a pattern.
 */
export function resolveEntryPoints({
  packageJson,
  packageDir,
  fileExists,
}: {
  packageJson: SurfacePackageJson;
  packageDir: string;
  fileExists: (file: string) => boolean;
}): ResolvedEntryPoints {
  const result: ResolvedEntryPoints = {
    hasExportsMap: packageJson.exports !== undefined,
    entries: [],
    patterns: [],
    unresolved: [],
  };

  const subpathTargets = new Map<string, unknown>();
  const exportsField = packageJson.exports;
  if (exportsField === undefined) {
    // `types` first, but a `types` pointing at a not-yet-built `dist` falls
    // back to the `main` source.
    const candidates = [packageJson.types, packageJson.main]
      .filter((value): value is string => value !== undefined)
      .map((value) => (value.startsWith("./") ? value : `./${value}`));
    const main =
      candidates.find((value) => fileExists(path.resolve(packageDir, value))) ??
      candidates[0];
    if (main) subpathTargets.set(".", main);
  } else if (
    exportsField &&
    typeof exportsField === "object" &&
    !Array.isArray(exportsField) &&
    Object.keys(exportsField).some((key) => key.startsWith("."))
  ) {
    for (const [key, value] of Object.entries(exportsField)) {
      subpathTargets.set(key, value);
    }
  } else {
    subpathTargets.set(".", exportsField);
  }

  for (const [subpath, value] of subpathTargets) {
    const target = pickTarget({ value });
    if (!target || !target.startsWith("./") || !CODE_FILE.test(target)) {
      if (target?.includes("*") && subpath.includes("*")) {
        result.patterns.push(subpath);
      }
      continue;
    }
    if (subpath.includes("*")) {
      result.patterns.push(subpath);
      continue;
    }
    const file = path.resolve(packageDir, target);
    if (fileExists(file)) result.entries.push({ subpath, file });
    else result.unresolved.push({ subpath, target });
  }

  result.entries.sort((a, b) => a.subpath < b.subpath ? -1 : 1);
  result.patterns.sort((a, b) => (a < b ? -1 : 1));
  return result;
}
