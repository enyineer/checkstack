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

/** The npm scope of first-party packages: they ship with the host release. */
export const FIRST_PARTY_SCOPE = "@checkstack/";

/**
 * Whether a package belongs to the platform itself (`@checkstack/*`). Bundled
 * first-party plugins are built and released together with the host, so they
 * are compatible with it by construction and need no `checkstack.engines`;
 * their `@checkstack/*` dependency ranges are still checked at install time.
 * Every other package is a third-party plugin and must declare `engines`.
 */
export function isFirstPartyPackage({ name }: { name: string }): boolean {
  return name.startsWith(FIRST_PARTY_SCOPE);
}

/**
 * The `checkstack.engines` range a plugin built today should declare: the
 * current host major, `^<major>.0.0` (`^1.0.0` for host 1.4.2, a prerelease
 * `1.0.0-rc.2` counts as `1.0.0`). Before 1.0 a caret pins the minor, so host
 * `0.149.0` gives `^0.149.0`.
 */
export function hostEnginesRange({
  hostVersion,
}: {
  hostVersion: string;
}): string {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(hostVersion.trim());
  if (!match) {
    throw new Error(
      `Cannot derive a checkstack.engines range from host version "${hostVersion}".`,
    );
  }
  const [, major, minor] = match;
  return major === "0" ? `^0.${minor}.0` : `^${major}.0.0`;
}

/**
 * Module Federation remote name of a runtime plugin, derived deterministically
 * from its npm package name so the host and the plugin's federation config
 * agree without coordination. MF remote names must be identifier-safe.
 * e.g. `@acme/widget-frontend` -> `acme_widget_frontend`.
 *
 * The derivation is NOT injective (`@acme/widget-frontend` and
 * `@acme-widget/frontend` both give `acme_widget_frontend`), and published
 * remotes embed the name at build time, so it can never change. Collisions are
 * detected instead: see {@link findRemoteNameCollisions}.
 */
export function mfRemoteName({ packageName }: { packageName: string }): string {
  return packageName.replace(/^@/, "").replaceAll(/[^a-zA-Z0-9]/g, "_");
}

/** Two or more packages whose derived remote names are identical. */
export interface RemoteNameCollision {
  remoteName: string;
  packageNames: string[];
}

/**
 * The packages among `packageNames` that share a Module Federation remote name.
 * The host registers remotes with `force: true`, so a collision silently
 * replaces one plugin's frontend with another's: refuse it at install and flag
 * it in `doctor` instead.
 */
export function findRemoteNameCollisions({
  packageNames,
}: {
  packageNames: readonly string[];
}): RemoteNameCollision[] {
  const byName = new Map<string, Set<string>>();
  for (const packageName of packageNames) {
    const remoteName = mfRemoteName({ packageName });
    const set = byName.get(remoteName) ?? new Set<string>();
    set.add(packageName);
    byName.set(remoteName, set);
  }
  return [...byName]
    .filter(([, set]) => set.size > 1)
    .map(([remoteName, set]) => ({ remoteName, packageNames: [...set].toSorted() }))
    .toSorted((a, b) => (a.remoteName < b.remoteName ? -1 : 1));
}
