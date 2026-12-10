/**
 * The single-package plugin layout (`checkstack.type: "plugin"`).
 *
 * One npm package carries the three parts of a plugin as entry points of its
 * `exports` map: `./common` (contract, access rules, metadata), `./backend`
 * (the `BackendPlugin`) and `./frontend` (the `FrontendPlugin`, built as a
 * Module Federation remote). The loader imports `./backend`, the host serves
 * the built remote of `./frontend`, and `./common` is importable by both.
 *
 * Everything here is pure so the installer, the loader, `plugin-pack`,
 * `doctor` and the dev server all agree on where the parts live.
 */

/** The three parts of a single-package plugin. */
export const PLUGIN_PARTS = ["common", "backend", "frontend"] as const;
export type PluginPart = (typeof PLUGIN_PARTS)[number];

/** The `exports` subpath a single-package plugin declares for each part. */
export const PLUGIN_PART_EXPORTS: Readonly<Record<PluginPart, string>> = {
  common: "./common",
  backend: "./backend",
  frontend: "./frontend",
};

/** The source file each part's entry point lives in (relative to the package). */
export const PLUGIN_PART_SOURCES: Readonly<Record<PluginPart, string>> = {
  common: "src/common/index.ts",
  backend: "src/backend/index.ts",
  frontend: "src/frontend/index.tsx",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * The file a package's `exports` map points a subpath at, or `undefined` when
 * the subpath is not declared. Understands both the string form
 * (`"./backend": "./src/backend/index.ts"`) and the condition form
 * (`"./backend": { "import": "./src/backend/index.ts" }`).
 */
export function exportTarget({
  exports,
  subpath,
}: {
  exports: unknown;
  subpath: string;
}): string | undefined {
  if (!isRecord(exports)) return undefined;
  const entry = exports[subpath];
  if (typeof entry === "string") return entry;
  if (isRecord(entry)) {
    for (const condition of ["import", "default", "bun", "types"]) {
      const target = entry[condition];
      if (typeof target === "string") return target;
    }
  }
  return undefined;
}

/**
 * The module specifier the loader imports to get a package's `BackendPlugin`:
 * the package itself for the three-package form, its `./backend` entry point
 * for a single-package plugin.
 */
export function backendModuleSpecifier({
  packageName,
  type,
}: {
  packageName: string;
  type: string;
}): string {
  return type === "plugin"
    ? `${packageName}/${PLUGIN_PART_EXPORTS.backend.slice(2)}`
    : packageName;
}

/**
 * The file (relative to the package root) that holds a package's backend
 * module, read from its `package.json`: the `./backend` export of a
 * single-package plugin, `main` / `exports["."]` of a backend package.
 */
export function backendEntryFile({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): string | undefined {
  const checkstack = isRecord(pkg.checkstack) ? pkg.checkstack : {};
  if (checkstack.type === "plugin") {
    return exportTarget({
      exports: pkg.exports,
      subpath: PLUGIN_PART_EXPORTS.backend,
    });
  }
  return (
    exportTarget({ exports: pkg.exports, subpath: "." }) ??
    (typeof pkg.main === "string" ? pkg.main : undefined)
  );
}

/**
 * The file (relative to the package root) the frontend host loads: the
 * `./frontend` export of a single-package plugin, `main` / `exports["."]` of a
 * frontend package.
 */
export function frontendEntryFile({
  pkg,
}: {
  pkg: Record<string, unknown>;
}): string | undefined {
  const checkstack = isRecord(pkg.checkstack) ? pkg.checkstack : {};
  if (checkstack.type === "plugin") {
    return exportTarget({
      exports: pkg.exports,
      subpath: PLUGIN_PART_EXPORTS.frontend,
    });
  }
  return (
    exportTarget({ exports: pkg.exports, subpath: "." }) ??
    (typeof pkg.main === "string" ? pkg.main : undefined)
  );
}

/**
 * The `plugins.type` values whose row carries a `BackendPlugin`: a backend
 * package of the three-package form, or a single-package plugin (whose
 * `./backend` entry point is the backend part).
 */
export const BACKEND_PLUGIN_TYPES = ["backend", "plugin"] as const;

/**
 * The `plugins.type` values whose row ships a Module Federation frontend
 * remote: a frontend package, or a single-package plugin (its `./frontend`
 * entry point, built to `dist/`).
 */
export const FRONTEND_PLUGIN_TYPES = ["frontend", "plugin"] as const;

/** Whether a package of this `checkstack.type` serves a backend plugin. */
export function hasBackendPart({ type }: { type: string }): boolean {
  return type === "backend" || type === "plugin";
}

/** Whether a package of this `checkstack.type` serves a frontend remote. */
export function hasFrontendPart({ type }: { type: string }): boolean {
  return type === "frontend" || type === "plugin";
}
