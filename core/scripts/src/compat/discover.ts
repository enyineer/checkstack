import { Glob } from "bun";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { extractErrorMessage } from "@checkstack/common";
import { z } from "zod";
import {
  EXPORT_SNAPSHOT_FILE,
  exportSnapshotSchema,
  type ExportSnapshot,
} from "../export-snapshot/schema";

export interface PluginPackage {
  name: string;
  /** Absolute package directory. */
  dir: string;
}

const rootPackageJsonSchema = z.object({
  name: z.string().optional(),
  workspaces: z
    .union([z.array(z.string()), z.object({ packages: z.array(z.string()) })])
    .optional(),
});

const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".git",
  ".tsbuild",
  ".turbo",
  "coverage",
]);
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;

function readJson({ file }: { file: string }): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * Finds the packages of a plugin: the workspace packages of a multi-package
 * plugin (`packages/*`), or the directory itself for a single-package plugin.
 */
export function discoverPluginPackages({
  rootDir,
}: {
  rootDir: string;
}): PluginPackage[] {
  const rootJsonPath = path.join(rootDir, "package.json");
  if (!existsSync(rootJsonPath)) {
    throw new Error(`No package.json found in ${rootDir}`);
  }
  const root = rootPackageJsonSchema.parse(readJson({ file: rootJsonPath }));
  const patterns = Array.isArray(root.workspaces)
    ? root.workspaces
    : (root.workspaces?.packages ?? []);

  const found = new Map<string, PluginPackage>();
  for (const pattern of patterns) {
    for (const match of new Glob(pattern).scanSync({
      cwd: rootDir,
      onlyFiles: false,
    })) {
      const dir = path.join(rootDir, match);
      const jsonPath = path.join(dir, "package.json");
      if (!existsSync(jsonPath)) continue;
      const parsed = rootPackageJsonSchema.parse(readJson({ file: jsonPath }));
      if (parsed.name) found.set(parsed.name, { name: parsed.name, dir });
    }
  }
  if (found.size === 0 && root.name) {
    found.set(root.name, { name: root.name, dir: rootDir });
  }
  return [...found.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

/** Lists the source files of a package (no `node_modules`, build output or `.d.ts`). */
export function listSourceFiles({ dir }: { dir: string }): string[] {
  const out: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) walk(path.join(current, entry.name));
      } else if (
        SOURCE_FILE.test(entry.name) &&
        !entry.name.endsWith(".d.ts")
      ) {
        out.push(path.join(current, entry.name));
      }
    }
  };
  walk(dir);
  return out.toSorted();
}

export interface SnapshotLoadResult {
  snapshots: Map<string, ExportSnapshot>;
  /** Snapshot files that exist but could not be parsed. */
  invalid: { file: string; reason: string }[];
}

function readSnapshot({
  file,
}: {
  file: string;
}): { snapshot: ExportSnapshot } | { reason: string } {
  try {
    const parsed = exportSnapshotSchema.safeParse(readJson({ file }));
    return parsed.success
      ? { snapshot: parsed.data }
      : { reason: parsed.error.issues[0]?.message ?? "invalid snapshot" };
  } catch (error) {
    return { reason: extractErrorMessage(error) };
  }
}

/**
 * Loads the export snapshots of the host packages INSTALLED for a plugin: the
 * `exports-snapshot.json` inside `node_modules/@checkstack/<name>`, searched from
 * the plugin directory up through its ancestors (hoisted workspace installs).
 */
export function loadInstalledSnapshots({
  fromDir,
  packageNames,
}: {
  fromDir: string;
  packageNames: string[];
}): SnapshotLoadResult {
  const result: SnapshotLoadResult = { snapshots: new Map(), invalid: [] };
  for (const packageName of packageNames) {
    let current = path.resolve(fromDir);
    for (;;) {
      const file = path.join(
        current,
        "node_modules",
        packageName,
        EXPORT_SNAPSHOT_FILE,
      );
      if (existsSync(file)) {
        const read = readSnapshot({ file });
        if ("snapshot" in read) result.snapshots.set(packageName, read.snapshot);
        else result.invalid.push({ file, reason: read.reason });
        break;
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  return result;
}

/**
 * Loads every snapshot found under a directory, for `--against <dir>`: a
 * checkout or `node_modules` of another host version (any `exports-snapshot.json`
 * below it) or a flat folder of `<package>.json` snapshot files.
 */
export function loadSnapshotsFromDir({ dir }: { dir: string }): SnapshotLoadResult {
  const result: SnapshotLoadResult = { snapshots: new Map(), invalid: [] };
  const accept = ({ file }: { file: string }): void => {
    const read = readSnapshot({ file });
    if ("snapshot" in read) {
      if (!result.snapshots.has(read.snapshot.package)) {
        result.snapshots.set(read.snapshot.package, read.snapshot);
      }
    } else {
      result.invalid.push({ file, reason: read.reason });
    }
  };
  const walk = (current: string, depth: number): void => {
    if (depth > 6) return;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory() || (entry.isSymbolicLink() && statSync(full).isDirectory())) {
        // Inside node_modules only the @checkstack scope can hold snapshots.
        const insideNodeModules = path.basename(current) === "node_modules";
        if (entry.name === ".git") continue;
        if (insideNodeModules && entry.name !== "@checkstack") continue;
        walk(full, depth + 1);
      } else if (entry.name === EXPORT_SNAPSHOT_FILE) {
        accept({ file: full });
      }
    }
  };
  walk(dir, 0);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".json") && entry.name !== EXPORT_SNAPSHOT_FILE) {
      const file = path.join(dir, entry.name);
      try {
        const raw = readJson({ file });
        if (raw && typeof raw === "object" && "entryPoints" in raw && "package" in raw) {
          accept({ file });
        }
      } catch {
        // Not a snapshot file; unrelated JSON in the folder is ignored.
      }
    }
  }
  return result;
}
