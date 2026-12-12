import { existsSync, readdirSync, readFileSync } from "node:fs";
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
