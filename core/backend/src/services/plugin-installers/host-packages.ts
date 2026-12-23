import fs from "node:fs";
import path from "node:path";
import {
  FIRST_PARTY_SCOPE,
  HOST_SHARED_DEPENDENCIES,
  pluginError,
} from "@checkstack/common/host";
import semver from "semver";
import { z } from "zod";

/**
 * One copy of the platform's packages, for the platform and every plugin.
 *
 * `secret()`, `field.*`, hooks, extension point refs and zod schemas all work
 * by identity or by a registry inside the module that created them. A plugin
 * that brought its own copy of `@checkstack/common` or `zod` would talk to a
 * different registry than the platform reads, and a secret field would look
 * like plain text. So an installed plugin never gets copies: its
 * `node_modules` links to the packages this platform is running.
 */

/** A package of the running platform, on disk. */
export interface HostPackage {
  name: string;
  version: string;
  /** Real path of the package directory. */
  dir: string;
}

const manifestSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
});

function readManifest(dir: string): z.infer<typeof manifestSchema> | undefined {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return undefined;
  const parsed = manifestSchema.safeParse(
    JSON.parse(fs.readFileSync(file, "utf8")),
  );
  return parsed.success ? parsed.data : undefined;
}

/** `node_modules/<name>` as Node resolves it for a module inside `fromDir`. */
function resolveDependency({
  name,
  fromDir,
}: {
  name: string;
  fromDir: string;
}): string | undefined {
  let current = fs.realpathSync(fromDir);
  for (;;) {
    const candidate = path.join(current, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return fs.realpathSync(candidate);
    }
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/** The directory of this very package, whatever way the platform is installed. */
const BACKEND_DIR = path.resolve(import.meta.dir, "..", "..", "..");

/**
 * The directories holding the platform's packages: `core/` and `plugins/` in
 * the image and in the repository, or `node_modules/@checkstack/` when the
 * platform itself was installed from npm (the dev server of a plugin).
 */
function packageParents(): string[] {
  const parent = path.dirname(BACKEND_DIR);
  return path.basename(parent) === "core"
    ? [parent, path.join(path.dirname(parent), "plugins")]
    : [parent];
}

let cached: ReadonlyMap<string, HostPackage> | undefined;

/**
 * Every package an installed plugin gets from the platform instead of a copy:
 * all `@checkstack/*` packages here, and the libraries whose objects cross the
 * plugin contract ({@link HOST_SHARED_DEPENDENCIES}).
 *
 * Read once: the platform's own files do not change while it runs.
 */
export function hostPackages(): ReadonlyMap<string, HostPackage> {
  cached ??= readHostPackages();
  return cached;
}

function readHostPackages(): Map<string, HostPackage> {
  const packages = new Map<string, HostPackage>();
  const add = (dir: string) => {
    const manifest = readManifest(dir);
    if (!manifest) return;
    packages.set(manifest.name, {
      name: manifest.name,
      version: manifest.version ?? "0.0.0",
      dir: fs.realpathSync(dir),
    });
  };
  for (const parent of packageParents()) {
    if (!fs.existsSync(parent)) continue;
    for (const entry of fs.readdirSync(parent)) {
      const dir = path.join(parent, entry);
      if (readManifest(dir)?.name.startsWith(FIRST_PARTY_SCOPE)) add(dir);
    }
  }
  for (const name of Object.keys(HOST_SHARED_DEPENDENCIES)) {
    // The copy the contract packages use, not just any copy.
    const from = packages.get("@checkstack/backend-api")?.dir ?? BACKEND_DIR;
    const dir = resolveDependency({ name, fromDir: from });
    if (dir) add(dir);
  }
  return packages;
}

/** The host packages a plugin package declares, with the range it asks for. */
export function declaredHostPackages({
  pkgDir,
  host = hostPackages(),
}: {
  pkgDir: string;
  host?: ReadonlyMap<string, HostPackage>;
}): Array<{ hostPackage: HostPackage; range: string }> {
  const manifest = readManifest(pkgDir);
  const declared = {
    ...manifest?.dependencies,
    ...manifest?.peerDependencies,
  };
  return Object.entries(declared).flatMap(([name, range]) => {
    const hostPackage = host.get(name);
    return hostPackage ? [{ hostPackage, range }] : [];
  });
}

/**
 * Link every host package a plugin package declares into that package's own
 * `node_modules`. The nearest `node_modules` wins, so whatever version a
 * library of the plugin brought along elsewhere stays with that library.
 */
export function linkHostPackages({
  pkgDir,
  host = hostPackages(),
}: {
  /** Real path of the installed plugin package. */
  pkgDir: string;
  host?: ReadonlyMap<string, HostPackage>;
}): void {
  for (const { hostPackage } of declaredHostPackages({ pkgDir, host })) {
    replaceWithLink({
      target: path.join(pkgDir, "node_modules", hostPackage.name),
      dir: hostPackage.dir,
    });
  }
}

/**
 * Replace every copy of a `@checkstack/*` host package anywhere below
 * `root` (the plugin's libraries may depend on contract packages too).
 */
export function replaceHostCopies({
  root,
  host = hostPackages(),
}: {
  root: string;
  host?: ReadonlyMap<string, HostPackage>;
}): void {
  const walk = (nodeModules: string) => {
    if (!fs.existsSync(nodeModules)) return;
    for (const entry of fs.readdirSync(nodeModules, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      const dir = path.join(nodeModules, entry.name);
      if (!entry.name.startsWith("@")) {
        walk(path.join(dir, "node_modules"));
        continue;
      }
      for (const scoped of fs.readdirSync(dir, { withFileTypes: true })) {
        if (scoped.isSymbolicLink() || !scoped.isDirectory()) continue;
        const name = `${entry.name}/${scoped.name}`;
        const target = path.join(dir, scoped.name);
        const hostPackage = name.startsWith(FIRST_PARTY_SCOPE)
          ? host.get(name)
          : undefined;
        if (hostPackage) replaceWithLink({ target, dir: hostPackage.dir });
        else walk(path.join(target, "node_modules"));
      }
    }
  };
  walk(path.join(root, "node_modules"));
}

function replaceWithLink({ target, dir }: { target: string; dir: string }): void {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.symlinkSync(dir, target, "dir");
}

/**
 * The host packages an installed plugin package would NOT share: what it
 * resolves is not the copy this platform runs. Empty when everything is shared.
 */
export function findUnsharedHostPackages({
  pkgDir,
  host = hostPackages(),
}: {
  pkgDir: string;
  host?: ReadonlyMap<string, HostPackage>;
}): HostPackage[] {
  return declaredHostPackages({ pkgDir, host })
    .map(({ hostPackage }) => hostPackage)
    .filter(
      ({ name, dir }) => resolveDependency({ name, fromDir: pkgDir }) !== dir,
    );
}

/** Refuse a plugin that would run on its own copy of a platform package. */
export function assertHostPackagesShared({
  packageName,
  pkgDir,
  host = hostPackages(),
}: {
  packageName: string;
  pkgDir: string;
  host?: ReadonlyMap<string, HostPackage>;
}): void {
  const [unshared] = findUnsharedHostPackages({ pkgDir, host });
  if (!unshared) return;
  throw pluginError({
    code: "CSP104",
    message:
      `Plugin '${packageName}' would run on its own copy of ${unshared.name} instead of the platform's (${unshared.version}), so the platform could not see what it registers, such as which settings are secret. It was not loaded. ` +
      `Pack it with \`bun run pack\` and install it again; do not ship node_modules in the package.`,
  });
}

/**
 * The libraries shared with the platform whose declared range excludes the
 * version the platform runs. The plugin gets the platform's copy either way,
 * so a range that excludes it means "not built for this".
 */
export function findSharedRangeMismatches({
  dependencies,
  host = hostPackages(),
}: {
  dependencies: Readonly<Record<string, string>>;
  host?: ReadonlyMap<string, HostPackage>;
}): Array<{ name: string; declared: string; actual: string }> {
  return Object.keys(HOST_SHARED_DEPENDENCIES).flatMap((name) => {
    const declared = dependencies[name];
    const actual = host.get(name)?.version;
    if (declared === undefined || actual === undefined) return [];
    if (semver.validRange(declared) === null) return [];
    return semver.satisfies(actual, declared)
      ? []
      : [{ name, declared, actual }];
  });
}
