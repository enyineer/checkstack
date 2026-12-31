import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** A CORE frontend plugin with a lean public Module Federation remote. */
export interface PublicRemotePackage {
  name: string;
  /** Absolute folder of the package. */
  dir: string;
}

/**
 * Every package marked `checkstack.publicRemote: true`. The same marker the
 * backend discovery uses (`core/backend/src/utils/plugin-discovery.ts`), so what
 * is built and what is served cannot drift.
 */
export function findPublicRemotes({ root }: { root: string }): PublicRemotePackage[] {
  const found: PublicRemotePackage[] = [];
  for (const scanDir of ["core", "plugins"]) {
    const base = path.join(root, scanDir);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      const dir = path.join(base, entry.name);
      const file = path.join(dir, "package.json");
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, "utf8")) as {
        name?: string;
        checkstack?: { publicRemote?: boolean };
      };
      if (pkg.name && pkg.checkstack?.publicRemote === true) found.push({ name: pkg.name, dir });
    }
  }
  return found.toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The remotes the server could not serve because they were never built. */
export function unbuiltPublicRemotes({ root }: { root: string }): string[] {
  return findPublicRemotes({ root })
    .filter(({ dir }) => !existsSync(path.join(dir, "dist", "mf-manifest.json")))
    .map(({ name }) => name);
}
