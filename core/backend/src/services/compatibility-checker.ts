import path from "node:path";
import fs from "node:fs";
import semver from "semver";
import { type InstallPackageMetadata } from "@checkstack/common";
import {
  HOST_SHARED_DEPENDENCIES,
  findRemoteNameCollisions,
  hasFrontendPart,
  isFirstPartyPackage,
  PLUGIN_API_VERSION,
} from "@checkstack/common/host";
import type { CompatibilityIssue } from "@checkstack/pluginmanager-common";
import type { PluginErrorCode } from "@checkstack/common";
import { rootLogger } from "../logger";
import { findSharedRangeMismatches } from "./plugin-installers/host-packages";

/** A {@link CompatibilityIssue} with the documented rule it breaks. */
export type HostCompatibilityIssue = CompatibilityIssue & {
  code: PluginErrorCode;
};

/**
 * Builds a snapshot of every `@checkstack/*` package the current process
 * can resolve, with its installed `version`. Used as the source of truth
 * for compatibility checks.
 *
 * We don't need a separate "core version" — every package version is its
 * own contract.
 */
export function loadCheckstackPackageVersions({
  workspaceRoot,
  runtimeDir,
}: {
  workspaceRoot: string;
  runtimeDir: string;
}): Map<string, string> {
  const versions = new Map<string, string>();

  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgJsonPath = path.join(dir, entry.name, "package.json");
      if (!fs.existsSync(pkgJsonPath)) continue;
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
        if (
          typeof pkg.name === "string" &&
          pkg.name.startsWith("@checkstack/") &&
          typeof pkg.version === "string"
         && // First-write wins: monorepo source wins over runtime_plugins
          !versions.has(pkg.name)) {
            versions.set(pkg.name, pkg.version);
          }
      } catch (error) {
        rootLogger.debug(`Failed to read ${pkgJsonPath}`, error);
      }
    }
  };

  walk(path.join(workspaceRoot, "core"));
  walk(path.join(workspaceRoot, "plugins"));
  walk(path.join(runtimeDir, "node_modules"));
  walk(path.join(runtimeDir, "node_modules", "@checkstack"));

  return versions;
}

/**
 * The host release as a plain `major.minor.patch`: a prerelease of a release
 * (`1.0.0-rc.2`) is judged as that release, since semver would otherwise rank
 * every rc below the `^1.0.0` it is a candidate for. `undefined` when the
 * version is not semver.
 */
export function hostReleaseCore({
  hostVersion,
}: {
  hostVersion: string;
}): string | undefined {
  const parsed = semver.parse(hostVersion);
  return parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : undefined;
}

/**
 * Whether a platform package satisfies a declared range. A prerelease counts as
 * the release it leads to, as in {@link hostReleaseCore}: a plugin packed for
 * `^1.0.0` can be tried on a `1.0.0-rc.3` platform.
 */
function satisfiesRelease({
  version,
  range,
}: {
  version: string;
  range: string;
}): boolean {
  const release = hostReleaseCore({ hostVersion: version });
  return (
    semver.satisfies(version, range) ||
    (release !== undefined && semver.satisfies(release, range))
  );
}

/**
 * Whether a package supports the host it is being installed on or loaded by,
 * judged from `checkstack.engines` against the platform release version.
 *
 * - A first-party (`@checkstack/*`) package ships with the host and is always
 *   compatible.
 * - A declared range must be valid and include the host release.
 * - A missing range is an issue when `requireEngines` (install: every new
 *   third-party package must declare one) and tolerated otherwise (boot: a
 *   plugin installed before the field existed keeps loading).
 */
export function checkHostEngines({
  pkg,
  hostVersion,
  requireEngines,
}: {
  pkg: {
    name: string;
    checkstack?: { engines?: string; apiVersion?: number };
  };
  hostVersion: string;
  requireEngines: boolean;
}): HostCompatibilityIssue | undefined {
  if (isFirstPartyPackage({ name: pkg.name })) return undefined;
  // A plugin built against a NEWER plugin-API generation than this host serves
  // cannot be expected to work, whatever its `engines` range says.
  const apiVersion = pkg.checkstack?.apiVersion;
  if (apiVersion !== undefined && apiVersion > PLUGIN_API_VERSION) {
    return {
      pluginName: pkg.name,
      kind: "platform-version-mismatch",
      code: "CSP708",
      dependency: "checkstack",
      declared: `apiVersion ${apiVersion}`,
      actual: `apiVersion ${PLUGIN_API_VERSION}`,
      message: `Plugin '${pkg.name}' was built for plugin API version ${apiVersion} but this platform (${hostVersion}) serves version ${PLUGIN_API_VERSION}. Upgrade Checkstack or install a version of the plugin built for API version ${PLUGIN_API_VERSION}.`,
    };
  }
  const declared = pkg.checkstack?.engines;
  if (declared === undefined) {
    return requireEngines
      ? {
          pluginName: pkg.name,
          kind: "platform-version-mismatch",
          code: "CSP707",
          dependency: "checkstack",
          declared: "(none)",
          actual: hostVersion,
          message: `Plugin '${pkg.name}' declares no \`checkstack.engines\`, so its compatibility with this platform (${hostVersion}) is unknown. Add \`"checkstack": { "engines": "^${hostVersion.split(".")[0]}.0.0" }\` to its package.json and re-pack it.`,
        }
      : undefined;
  }
  if (semver.validRange(declared) === null) {
    return {
      pluginName: pkg.name,
      kind: "platform-version-mismatch",
      code: "CSP707",
      dependency: "checkstack",
      declared,
      actual: hostVersion,
      message: `Plugin '${pkg.name}' declares \`checkstack.engines\` "${declared}", which is not a valid semver range. Use a range such as "^${hostVersion.split(".")[0]}.0.0".`,
    };
  }
  const release = hostReleaseCore({ hostVersion });
  if (release === undefined) return undefined;
  if (!semver.satisfies(release, declared)) {
    return {
      pluginName: pkg.name,
      kind: "platform-version-mismatch",
      code: "CSP707",
      dependency: "checkstack",
      declared,
      actual: hostVersion,
      message: `Plugin '${pkg.name}' supports Checkstack ${declared} but this platform is ${hostVersion}. Install a version of the plugin built for Checkstack ${hostVersion.split(".")[0]}.x, or run a Checkstack release the plugin supports.`,
    };
  }
  return undefined;
}

/**
 * The derived Module Federation remote name (`@acme/widget-frontend` ->
 * `acme_widget_frontend`) is not injective, and the host registers remotes with
 * `force: true`: a second package with the same derived name would silently
 * replace the first one's frontend. Refuse an incoming frontend whose remote
 * name equals another incoming or already present package's, naming both.
 */
export function checkRemoteNameCollisions({
  incoming,
  existing,
}: {
  incoming: readonly InstallPackageMetadata[];
  existing: readonly string[];
}): HostCompatibilityIssue[] {
  const incomingFrontends = incoming
    .filter((pkg) => hasFrontendPart({ type: pkg.checkstack.type }))
    .map((pkg) => pkg.name);
  if (incomingFrontends.length === 0) return [];
  const incomingAll = new Set(incoming.map((pkg) => pkg.name));
  const known = [
    ...new Set([...incomingAll, ...existing.filter((name) => !incomingAll.has(name))]),
  ];
  const collisions = findRemoteNameCollisions({ packageNames: known });
  return collisions
    .filter((collision) =>
      collision.packageNames.some((name) => incomingFrontends.includes(name)),
    )
    .flatMap((collision) =>
      collision.packageNames
        .filter((name) => incomingFrontends.includes(name))
        .map((name): HostCompatibilityIssue => {
          const others = collision.packageNames.filter((other) => other !== name);
          return {
            pluginName: name,
            kind: "remote-name-collision",
            code: "CSP712",
            dependency: collision.remoteName,
            declared: name,
            actual: others.join(", "),
            message: `Plugin '${name}' and '${others.join("', '")}' derive the same frontend remote name '${collision.remoteName}', so one would silently replace the other's frontend. Rename one of the packages.`,
          };
        }),
    );
}

/**
 * Check that every `@checkstack/*` dep declared by a plugin (and its bundle
 * siblings) is satisfiable from the loaded package set OR from another
 * package in the same install bundle.
 *
 * Returns an empty array when compatible, a populated array of issues otherwise.
 */
export function checkCompatibility({
  packages,
  loadedVersions,
  hostVersion,
  installedPackageNames = [],
}: {
  packages: InstallPackageMetadata[];
  loadedVersions: Map<string, string>;
  /**
   * Names of the packages already installed (their remotes are registered with
   * the host). With the loaded `@checkstack/*` packages they are what an
   * incoming frontend's Module Federation remote name must not collide with.
   */
  installedPackageNames?: readonly string[];
  /**
   * The platform release version. Each package's `checkstack.engines` is
   * checked against it (and is required, unless first-party).
   */
  hostVersion: string;
}): HostCompatibilityIssue[] {
  const issues: HostCompatibilityIssue[] = [];
  for (const pkg of packages) {
    const issue = checkHostEngines({
      pkg,
      hostVersion,
      requireEngines: true,
    });
    if (issue) issues.push(issue);
  }

  issues.push(
    ...checkRemoteNameCollisions({
      incoming: packages,
      existing: [...loadedVersions.keys(), ...installedPackageNames],
    }),
  );

  // Bundle-internal deps: plugins in the same install set satisfy each other.
  const bundleVersions = new Map<string, string>();
  for (const pkg of packages) {
    bundleVersions.set(pkg.name, pkg.version);
  }

  for (const pkg of packages) {
    const deps = pkg.dependencies ?? {};
    // The plugin runs on the platform's copy of these, whatever it asked for.
    for (const { name, declared, actual } of findSharedRangeMismatches({
      dependencies: deps,
    })) {
      issues.push({
        pluginName: pkg.name,
        kind: "version-mismatch",
        code: "CSP709",
        dependency: name,
        declared,
        actual,
        message: `Plugin '${pkg.name}' requires ${name}@${declared} but plugins run on the platform's ${name} ${actual}. Set ${name} to a range that includes it (the scaffold uses "${HOST_SHARED_DEPENDENCIES[name]}"), test the plugin and pack it again.`,
      });
    }
    for (const [depName, declaredRange] of Object.entries(deps)) {
      if (!depName.startsWith("@checkstack/")) continue;

      // Skip workspace ranges — these only appear in monorepo source files,
      // never in published tarballs (the pack CLI rewrites them). If we see
      // one here it's a sign the plugin wasn't packed via our CLI.
      if (declaredRange.startsWith("workspace:")) {
        issues.push({
          pluginName: pkg.name,
          kind: "version-mismatch",
          code: "CSP711",
          dependency: depName,
          declared: declaredRange,
          message: `Plugin '${pkg.name}' depends on '${depName}' with unresolved 'workspace:*' range. Pack it with \`bun run pack\` instead of \`bun pm pack\`: it writes the real versions.`,
        });
        continue;
      }

      const bundleVersion = bundleVersions.get(depName);
      if (bundleVersion !== undefined) {
        if (!semver.satisfies(bundleVersion, declaredRange)) {
          issues.push({
            pluginName: pkg.name,
            kind: "version-mismatch",
            code: "CSP709",
            dependency: depName,
            declared: declaredRange,
            actual: bundleVersion,
            message: `Plugin '${pkg.name}' requires ${depName}@${declaredRange} but the bundle ships ${bundleVersion}. Pack all packages of the plugin together with \`bun run pack\`.`,
          });
        }
        continue;
      }

      const loadedVersion = loadedVersions.get(depName);
      if (loadedVersion === undefined) {
        issues.push({
          pluginName: pkg.name,
          kind: "missing-dependency",
          code: "CSP710",
          dependency: depName,
          declared: declaredRange,
          message: `Plugin '${pkg.name}' depends on '${depName}' which is not part of this platform and not in the install bundle. Remove the dependency, or pack the plugin with --bundle if it is your own package.`,
        });
        continue;
      }

      if (!satisfiesRelease({ version: loadedVersion, range: declaredRange })) {
        issues.push({
          pluginName: pkg.name,
          kind: "version-mismatch",
          code: "CSP709",
          dependency: depName,
          declared: declaredRange,
          actual: loadedVersion,
          message: `Plugin '${pkg.name}' requires ${depName}@${declaredRange} but this platform has ${loadedVersion}. Install a version of the plugin built for this platform, or update the platform.`,
        });
      }
    }
  }

  return issues;
}
