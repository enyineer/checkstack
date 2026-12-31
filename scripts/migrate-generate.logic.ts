import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";

const PackageJsonSchema = z.object({
  name: z.string(),
  scripts: z.record(z.string(), z.string()).optional(),
});

export interface MigratablePackage {
  /** The workspace package name (`@checkstack/catalog-backend`). */
  name: string;
  /** Repo-relative folder (`core/catalog-backend`). */
  dir: string;
}

/**
 * Every workspace package that owns migrations: it declares its tables in
 * `src/schema.ts` and ships a `drizzle/` folder. Each one must expose the
 * `generate` script (`checkstack-migrate-generate`), which is how the next
 * migration is produced for all of them the same way.
 */
export function findMigratablePackages({
  root,
}: {
  root: string;
}): { packages: MigratablePackage[]; missingScript: MigratablePackage[] } {
  const packages: MigratablePackage[] = [];
  const missingScript: MigratablePackage[] = [];
  for (const group of ["core", "plugins"]) {
    const groupDir = path.join(root, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir).toSorted()) {
      const dir = path.join(groupDir, entry);
      const pkgPath = path.join(dir, "package.json");
      if (!existsSync(pkgPath)) continue;
      if (!existsSync(path.join(dir, "drizzle"))) continue;
      if (!existsSync(path.join(dir, "src", "schema.ts"))) continue;
      const pkg = PackageJsonSchema.parse(JSON.parse(readFileSync(pkgPath, "utf8")));
      const found = { name: pkg.name, dir: `${group}/${entry}` };
      packages.push(found);
      if (pkg.scripts?.generate !== "checkstack-migrate-generate") {
        missingScript.push(found);
      }
    }
  }
  return { packages, missingScript };
}

/** Every file under `dirs` (relative to `root`) with its bytes, untracked files included. */
export type DirSnapshot = Map<string, Buffer>;

function walk({ dir, into, root }: { dir: string; into: DirSnapshot; root: string }): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk({ dir: full, into, root });
    else into.set(path.relative(root, full), readFileSync(full));
  }
}

/**
 * Read the state of the given folders from DISK, not from git. The dry run
 * compares it before and after generating, so a migration file that is new and
 * not yet committed (git's `??`) is part of the baseline instead of a false
 * "the generator changed something" failure.
 */
export function snapshotDirs({ root, dirs }: { root: string; dirs: readonly string[] }): DirSnapshot {
  const snapshot: DirSnapshot = new Map();
  for (const dir of dirs) walk({ dir: path.join(root, dir), into: snapshot, root });
  return snapshot;
}

/** What generating did between two snapshots. */
export function diffSnapshots({
  before,
  after,
}: {
  before: DirSnapshot;
  after: DirSnapshot;
}): { created: string[]; modified: string[]; removed: string[] } {
  const created: string[] = [];
  const modified: string[] = [];
  for (const [file, bytes] of after) {
    const previous = before.get(file);
    if (previous === undefined) created.push(file);
    else if (!previous.equals(bytes)) modified.push(file);
  }
  const removed = [...before.keys()].filter((file) => !after.has(file));
  return { created: created.toSorted(), modified: modified.toSorted(), removed: removed.toSorted() };
}

/** Put the folders back exactly as `before` was (the dry run must leave nothing behind). */
export function restoreSnapshot({
  root,
  before,
  after,
}: {
  root: string;
  before: DirSnapshot;
  after: DirSnapshot;
}): void {
  for (const file of after.keys()) {
    if (!before.has(file)) rmSync(path.join(root, file), { force: true });
  }
  for (const [file, bytes] of before) {
    const full = path.join(root, file);
    mkdirSync(path.dirname(full), { recursive: true });
    if (!existsSync(full) || !readFileSync(full).equals(bytes)) writeFileSync(full, bytes);
  }
}
