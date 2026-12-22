import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import {
  backendEntryFile,
  frontendEntryFile,
  hasBackendPart,
  type CheckstackPackageType,
} from "@checkstack/common";
import { HOST_FRONTENDS } from "./dev-host-frontends";

/**
 * Which backend plugins the dev server loads next to the plugin under
 * development.
 *
 * The answer is "the platform a real instance has": every backend this package
 * depends on (all of `core/*-backend`, the in-memory queue and cache, local
 * storage and secrets, password sign-in), so a contribution to ANY extension
 * point arrives at its owner. On top come the backends the plugin itself needs:
 *
 *  1. The plugin's `dependencies` and `peerDependencies` are walked, and every
 *     package with a backend part (`checkstack.type` `backend`, or `plugin`,
 *     loaded from its `./backend` entry) is loaded, transitively.
 *  2. A contract package (`X-backend-api`, `X-common`) has no backend part. It
 *     stands for its owner: `X-backend` is loaded when it is installed.
 *     An `X-backend-api` whose owner is NOT installed is reported, because
 *     whatever the plugin contributes to it would go nowhere.
 *
 * A package is resolved from its dependent's own directory first (how Node
 * resolves it, and the only way that works under an isolated `node_modules`),
 * then from the plugin, then from this package.
 *
 * Order is not topological: the platform's own dependency sorter handles that.
 */

/** This package's own directory (where the platform plugins resolve from). */
export const DEV_SERVER_PACKAGE_DIR = path.resolve(import.meta.dirname, "..");

/** The host apps themselves: started by the dev server, never loaded as plugins. */
const HOST_APPS: ReadonlySet<string> = new Set([
  "@checkstack/backend",
  "@checkstack/frontend",
]);

interface PackageJson {
  name?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  checkstack?: {
    type?: CheckstackPackageType;
    pluginId?: string;
    bundle?: string[];
  };
  main?: string;
  exports?: unknown;
}

export interface ResolvedPlugin {
  name: string;
  packageDir: string;
  /** The file to import, absolute. */
  modulePath: string;
  /**
   * The entry of its frontend, absolute, when it has one and the platform list
   * (`dev-host-frontends.ts`) does not load it already: another vendor's plugin,
   * or a built-in one the plugin builds on.
   */
  frontend?: { name: string; entry: string };
}

/** A contract the plugin contributes through whose owner is not installed. */
export interface MissingHost {
  /** The contract package the plugin depends on (`@acme/foo-backend-api`). */
  contract: string;
  /** The package that would own it (`@acme/foo-backend`). */
  owner: string;
}

export interface DevBackendPlugins {
  plugins: ResolvedPlugin[];
  missingHosts: MissingHost[];
  /** Platform packages of this package's `dependencies` that did not resolve. */
  missingPlatform: string[];
}

/** `@acme/foo-backend-api` and `@acme/foo-common` belong to `@acme/foo-backend`. */
export function contractOwner({
  name,
}: {
  name: string;
}): { owner: string; isBackendContract: boolean } | undefined {
  const match = /^((?:@[^/]+\/)?[^/]+)-(backend-api|common)$/.exec(name);
  return match
    ? { owner: `${match[1]}-backend`, isBackendContract: match[2] === "backend-api" }
    : undefined;
}

type Resolve = (from: string, request: string) => string | undefined;

const nodeResolve: Resolve = (from, request) => {
  try {
    return createRequire(from).resolve(request);
  } catch {
    return undefined;
  }
};

export function resolveDevBackendPlugins({
  pluginDir,
  devServerDir = DEV_SERVER_PACKAGE_DIR,
  readFile = (p) => fs.readFileSync(p, "utf8"),
  resolveFrom = nodeResolve,
}: {
  /** The package under development (the cwd of the dev command). */
  pluginDir: string;
  /** Where the platform plugins are declared and resolve from. */
  devServerDir?: string;
  readFile?: (p: string) => string;
  resolveFrom?: Resolve;
}): DevBackendPlugins {
  const readPackage = (file: string): PackageJson =>
    JSON.parse(readFile(file)) as PackageJson;
  const pluginPkg = readPackage(path.join(pluginDir, "package.json"));

  // The plugin's own packages are loaded as the plugin, not next to it.
  const own = new Set([
    ...(pluginPkg.name ? [pluginPkg.name] : []),
    ...(pluginPkg.checkstack?.bundle ?? []),
  ]);

  const locate = ({ name, fromDir }: { name: string; fromDir: string }) => {
    for (const dir of [fromDir, pluginDir, devServerDir]) {
      const found = resolveFrom(
        path.join(dir, "package.json"),
        `${name}/package.json`,
      );
      if (found) return found;
    }
    return undefined;
  };

  const frontendOf = ({
    name,
    pkg,
    packageDir,
  }: {
    name: string;
    pkg: PackageJson;
    packageDir: string;
  }): ResolvedPlugin["frontend"] => {
    if (pkg.checkstack?.type === "plugin") {
      const entry = frontendEntryFile({ pkg: pkg as Record<string, unknown> });
      return entry ? { name, entry: path.resolve(packageDir, entry) } : undefined;
    }
    const sibling = name.replace(/-backend$/, "-frontend");
    if (sibling === name || own.has(sibling) || sibling in HOST_FRONTENDS) return undefined;
    const file = locate({ name: sibling, fromDir: packageDir });
    return file
      ? {
          name: sibling,
          entry: path.resolve(
            path.dirname(file),
            readPackage(file).main ?? "src/index.tsx",
          ),
        }
      : undefined;
  };

  const plugins = new Map<string, ResolvedPlugin>();
  const missingHosts: MissingHost[] = [];
  const visited = new Set<string>(own);
  const queue: Array<{ name: string; fromDir: string }> = [];

  const enqueueDependencies = ({
    pkg,
    fromDir,
  }: {
    pkg: PackageJson;
    fromDir: string;
  }) => {
    for (const block of [pkg.dependencies, pkg.peerDependencies]) {
      for (const name of Object.keys(block ?? {})) queue.push({ name, fromDir });
    }
  };

  const drain = () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { name, fromDir } = next;
      if (visited.has(name) || HOST_APPS.has(name)) continue;
      visited.add(name);
      const pkgJsonPath = locate({ name, fromDir });
      // Not installed (or a package that hides its package.json, which no
      // Checkstack package does): the import itself reports it at boot.
      if (!pkgJsonPath) continue;
      const pkg = readPackage(pkgJsonPath);
      if (!pkg.checkstack?.type) continue;
      const packageDir = path.dirname(pkgJsonPath);
      enqueueDependencies({ pkg, fromDir: packageDir });

      const contract = contractOwner({ name });
      if (contract && !own.has(contract.owner)) {
        if (locate({ name: contract.owner, fromDir: packageDir })) {
          queue.push({ name: contract.owner, fromDir: packageDir });
        } else if (contract.isBackendContract) {
          missingHosts.push({ contract: name, owner: contract.owner });
        }
      }

      if (!hasBackendPart({ type: pkg.checkstack.type })) continue;
      const frontend = frontendOf({ name, pkg, packageDir });
      plugins.set(name, {
        name,
        packageDir,
        ...(frontend ? { frontend } : {}),
        // A single-package plugin's backend is its `./backend` entry point.
        modulePath: path.resolve(
          packageDir,
          backendEntryFile({ pkg: pkg as Record<string, unknown> }) ??
            pkg.main ??
            "src/index.ts",
        ),
      });
    }
  };

  // The plugin first, so a copy it installs itself wins over ours.
  enqueueDependencies({ pkg: pluginPkg, fromDir: pluginDir });
  // A sibling package's needs are the plugin's needs too (three-package form).
  for (const sibling of pluginPkg.checkstack?.bundle ?? []) {
    const file = locate({ name: sibling, fromDir: pluginDir });
    if (file) enqueueDependencies({ pkg: readPackage(file), fromDir: path.dirname(file) });
  }
  drain();

  const platform = Object.keys(
    readPackage(path.join(devServerDir, "package.json")).dependencies ?? {},
  ).filter((name) => name.startsWith("@checkstack/"));
  const missingPlatform = platform.filter(
    (name) => !own.has(name) && !locate({ name, fromDir: devServerDir }),
  );
  for (const name of platform) queue.push({ name, fromDir: devServerDir });
  drain();

  return { plugins: [...plugins.values()], missingHosts, missingPlatform };
}
