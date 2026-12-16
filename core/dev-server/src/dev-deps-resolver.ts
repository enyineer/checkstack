import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { backendEntryFile, hasBackendPart } from "@checkstack/common";

/**
 * Walks the plugin's `package.json#dependencies` and returns the file paths
 * of every `@checkstack/*` backend plugin module that should be co-loaded
 * by the dev server.
 *
 * Why this exists: the dev server boots `core/backend` with
 * `skipDiscovery: true` and a single manual plugin (the one under
 * development). Real plugins almost always depend on platform plugins
 * (`@checkstack/healthcheck-backend`, `@checkstack/notification-backend`,
 * `@checkstack/catalog-backend`, …) — without those, the host plugin's
 * `init()` calls into unregistered services and the boot deadlocks or
 * crashes.
 *
 * Resolution rules:
 *   1. Recursively walk `dependencies` (and `peerDependencies`) of the
 *      plugin under dev.
 *   2. Only follow packages whose name starts with `@checkstack/`.
 *   3. Only include packages with a backend part: `checkstack.type` `backend`,
 *      or `plugin` (a single-package plugin, loaded from its `./backend` entry).
 *      Common-type packages provide types and are pulled in automatically
 *      by the TS importer; frontend-type packages are loaded by the Vite
 *      dev server, not the backend.
 *   4. Skip the plugin under dev itself (its module path is passed
 *      separately as the primary).
 *   5. Auto-include `@checkstack/queue-memory-backend` +
 *      `@checkstack/cache-memory-backend` when no other queue/cache
 *      strategy is in the resolved set, so `coreServices.queueManager` /
 *      `coreServices.cacheManager` have a registered strategy on boot.
 *      These are the cheapest, zero-config providers — fine for dev.
 *   6. Always include `@checkstack/auth-backend` (and the notification plugin
 *      it needs at runtime). The dev personas
 *      (`--as editor|viewer|guest`) are authorized by the REAL auth plugin
 *      (roles, teams, grants), and the frontend's gate facts come from it.
 *      It is looked up from the plugin first, then from the dev server's own
 *      install (a peer dependency), so plugins need not declare it.
 *
 * Returns absolute paths suitable for a child process to `bun run` /
 * `import()`. Order is *not* topological — the platform's own dependency
 * sorter inside `loadPlugins` handles that.
 */

/** This package's own directory (where its peer dependencies resolve from). */
const DEV_SERVER_PACKAGE_DIR = path.resolve(import.meta.dirname, "..");

interface PackageJson {
  name?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  checkstack?: {
    type?: "backend" | "frontend" | "common" | "plugin" | "tooling" | "backend-api";
    pluginId?: string;
  };
  main?: string;
  exports?: unknown;
}

interface ResolvedPlugin {
  name: string;
  packageDir: string;
  /** Path to import (the package.json `main` resolved to absolute). */
  modulePath: string;
}

/**
 * Resolve the set of backend plugins the dev server should load alongside
 * the plugin under development.
 *
 * @param input.pluginDir   The plugin author's repo root (the cwd of the
 *                          dev command).
 * @param input.readFile    Injectable for tests; defaults to
 *                          `fs.readFileSync`.
 * @param input.resolveFrom Injectable for tests; defaults to Node's
 *                          `createRequire(...).resolve(...)`.
 */
export function resolveCorePluginDeps({
  pluginDir,
  readFile = (p) => fs.readFileSync(p, "utf8"),
  resolveFrom,
  fallbackDir = DEV_SERVER_PACKAGE_DIR,
}: {
  pluginDir: string;
  readFile?: (p: string) => string;
  resolveFrom?: (from: string, request: string) => string | undefined;
  /** Second place to look for packages the plugin does not declare. */
  fallbackDir?: string;
}): ResolvedPlugin[] {
  const pluginPkgPath = path.join(pluginDir, "package.json");
  const pluginPkg = JSON.parse(readFile(pluginPkgPath)) as PackageJson;
  const pluginUnderDevName = pluginPkg.name;

  // Default resolver uses createRequire from the plugin's package.json so
  // node_modules lookup matches what `bun run` would do at runtime.
  const defaultResolve =
    resolveFrom ??
    ((from: string, request: string): string | undefined => {
      try {
        const req = createRequire(from);
        return req.resolve(request);
      } catch {
        return undefined;
      }
    });

  const resolved = new Map<string, ResolvedPlugin>();
  // Each queued dependency remembers WHERE it was declared: a package is
  // resolved from its dependent's own directory first (how Node resolves it,
  // and the only way that works under an isolated `node_modules` layout),
  // then from the plugin's.
  const queue: Array<{ name: string; fromDir: string }> = [];

  const seedFromPkg = ({
    pkg,
    fromDir,
  }: {
    pkg: PackageJson;
    fromDir: string;
  }) => {
    for (const block of [pkg.dependencies, pkg.peerDependencies]) {
      if (!block) continue;
      for (const dep of Object.keys(block)) {
        if (!dep.startsWith("@checkstack/")) continue;
        if (dep === pluginUnderDevName) continue;
        queue.push({ name: dep, fromDir });
      }
    }
  };

  const drain = () => {
    while (queue.length > 0) {
      const { name: depName, fromDir } = queue.shift()!;
      if (resolved.has(depName)) continue;

      const pkgJsonPath =
        defaultResolve(
          path.join(fromDir, "package.json"),
          `${depName}/package.json`,
        ) ??
        defaultResolve(
          path.join(pluginDir, "package.json"),
          `${depName}/package.json`,
        );
      if (!pkgJsonPath) {
        // Dep declared but not actually installed — surface during boot,
        // not here. The `loadPlugins` import will throw with a clear msg.
        continue;
      }

      const pkg = JSON.parse(readFile(pkgJsonPath)) as PackageJson;
      const packageDir = path.dirname(pkgJsonPath);

      // Only enqueue further deps once we've decided to (or not to) load
      // this package — but always walk the graph. A common-type package
      // can transitively depend on a backend-type package.
      seedFromPkg({ pkg, fromDir: packageDir });

      if (!hasBackendPart({ type: pkg.checkstack?.type ?? "" })) continue;

      const main = readMain(pkg, pkgJsonPath, readFile);
      resolved.set(depName, {
        name: depName,
        packageDir,
        modulePath: path.resolve(packageDir, main),
      });
    }
  };

  seedFromPkg({ pkg: pluginPkg, fromDir: pluginDir });
  drain();

  // Auto-include the dev-mode defaults unless the dep graph already supplies
  // them: in-memory queue + cache providers (operators wire BullMQ / Redis in
  // production) and the auth plugin (it authorizes the dev personas). An
  // included package brings ITS OWN backend dependencies with it (auth needs
  // notification, for one), so the walk continues from each addition.
  const autoIncludes = [
    { needle: "queue-memory-backend", siblings: ["queue-bullmq-backend"] },
    { needle: "auth-backend", siblings: [] },
    // auth sends password-reset mail through the notification plugin (a
    // runtime client, not a package dependency), so it cannot boot without it.
    { needle: "notification-backend", siblings: [] },
    // don't force the memory default if Redis is wired
    { needle: "cache-memory-backend", siblings: ["cache-redis-backend"] },
  ];
  for (const { needle, siblings } of autoIncludes) {
    const added = ensureProvider({
      needle,
      siblings,
      resolved,
      pluginDir,
      fallbackDir,
      readFile,
      resolveFrom: defaultResolve,
    });
    if (!added) continue;
    seedFromPkg({ pkg: added.pkg, fromDir: added.packageDir });
    drain();
  }

  return [...resolved.values()];
}

function readMain(
  pkg: PackageJson,
  pkgJsonPath: string,
  readFile: (p: string) => string,
): string {
  const raw = JSON.parse(readFile(pkgJsonPath)) as Record<string, unknown>;
  // A single-package plugin's backend is its `./backend` entry point.
  const backendEntry = backendEntryFile({ pkg: raw });
  if (backendEntry) return backendEntry;
  return typeof raw.main === "string" ? raw.main : "src/index.ts";
}

/**
 * If none of `siblings` is already in the resolved set, attempt to add
 * `needle` (a known in-memory dev provider). Silently no-op if `needle`
 * isn't installed — operators may have a different provider wired up.
 * Returns the package it added (so the caller can walk its dependencies).
 */
function ensureProvider({
  needle,
  siblings,
  resolved,
  pluginDir,
  fallbackDir,
  readFile,
  resolveFrom,
}: {
  needle: string;
  siblings: string[];
  resolved: Map<string, ResolvedPlugin>;
  pluginDir: string;
  fallbackDir: string;
  readFile: (p: string) => string;
  resolveFrom: (from: string, request: string) => string | undefined;
}): { pkg: PackageJson; packageDir: string } | undefined {
  const fqNeedle = `@checkstack/${needle}`;
  if (resolved.has(fqNeedle)) return undefined;
  for (const sibling of siblings) {
    if (resolved.has(`@checkstack/${sibling}`)) return undefined;
  }
  const pkgJsonPath =
    resolveFrom(
      path.join(pluginDir, "package.json"),
      `${fqNeedle}/package.json`,
    ) ??
    resolveFrom(
      path.join(fallbackDir, "package.json"),
      `${fqNeedle}/package.json`,
    );
  if (!pkgJsonPath) return undefined;
  const pkg = JSON.parse(readFile(pkgJsonPath)) as PackageJson;
  if (!hasBackendPart({ type: pkg.checkstack?.type ?? "" })) return undefined;
  const packageDir = path.dirname(pkgJsonPath);
  const main = readMain(pkg, pkgJsonPath, readFile);
  resolved.set(fqNeedle, {
    name: fqNeedle,
    packageDir,
    modulePath: path.resolve(packageDir, main),
  });
  return { pkg, packageDir };
}
