/**
 * Pure `compatibility` and `shared-deps` checks for `checkstack-scripts doctor`
 * (and so for `plugin-pack`, which runs doctor first).
 *
 * - `compatibility`: `checkstack.engines` is present, a valid and bounded range,
 *   and includes the host release the plugin's `@checkstack/*` dependencies come
 *   from.
 * - `shared-deps`: a frontend plugin's dependencies on the Module Federation
 *   shared singletons can be satisfied by what the host shares.
 *
 * The shared set is read from `@checkstack/frontend-api` (the same declaration
 * the host and every remote build from); nothing here lists it again.
 */
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import { pluginCheckstackBlockSchema, pluginPackageTypeSchema } from "@checkstack/common";
import {
  HOST_SHARED_DEPENDENCIES,
  findRemoteNameCollisions,
  PLUGIN_API_VERSION,
  hasFrontendPart,
  hostEnginesRange,
  isFirstPartyPackage,
} from "@checkstack/common/host";
import { FEDERATION_SHARED, type FederationShare } from "@checkstack/frontend-api/host/federation-shared";

export type CompatCheck = "compatibility" | "shared-deps";

export interface CompatFinding {
  check: CompatCheck;
  message: string;
}

interface PackageLike {
  name?: unknown;
  checkstack?: unknown;
  dependencies?: unknown;
  devDependencies?: unknown;
  peerDependencies?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A version no real host reaches: a range that accepts it has no upper bound. */
const FAR_FUTURE_HOST = "9999.0.0";

/** A host version as `major.minor.patch`: `1.0.0-rc.2` is judged as `1.0.0`. */
function releaseCore({ version }: { version: string }): string | undefined {
  const parsed = semver.parse(version);
  return parsed ? `${parsed.major}.${parsed.minor}.${parsed.patch}` : undefined;
}

/**
 * The host release the `@checkstack/*` packages visible from `dir` belong to.
 *
 * `@checkstack/backend` carries the release it shipped with
 * (`src/generated/release-version.ts`, written by `generate:release-version`
 * when the release is versioned), and every scaffolded plugin has it as a dev
 * dependency. Inside the monorepo the release package is read directly. Returns
 * `undefined` when neither is found, which skips the consistency check rather
 * than guessing.
 */
export function readHostRelease({ dir }: { dir: string }): string | undefined {
  let current = path.resolve(dir);
  for (;;) {
    const releasePkg = path.join(current, "core", "release", "package.json");
    if (fs.existsSync(releasePkg)) {
      const version = (
        JSON.parse(fs.readFileSync(releasePkg, "utf8")) as { version?: unknown }
      ).version;
      if (typeof version === "string") return version;
    }
    const generated = path.join(
      current,
      "node_modules",
      "@checkstack",
      "backend",
      "src",
      "generated",
      "release-version.ts",
    );
    if (fs.existsSync(generated)) {
      const match = /RELEASE_VERSION\s*=\s*"([^"]+)"/.exec(
        fs.readFileSync(generated, "utf8"),
      );
      if (match) return match[1];
    }
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * Check one package's `checkstack.engines`.
 *
 * @param hostRelease the host release its `@checkstack/*` dependencies belong
 *   to ({@link readHostRelease}); omit when unknown.
 */
export function auditCompatibility({
  pkg,
  hostRelease,
}: {
  pkg: PackageLike;
  hostRelease?: string;
}): CompatFinding[] {
  const name = typeof pkg.name === "string" ? pkg.name : "(unnamed)";
  const block = isRecord(pkg.checkstack) ? pkg.checkstack : {};
  const engines = block.engines;
  const example = hostRelease
    ? hostEnginesRange({ hostVersion: hostRelease })
    : "^1.0.0";
  const finding = (message: string): CompatFinding[] => [
    { check: "compatibility", message },
  ];

  const apiVersion = block.apiVersion;
  const apiFindings: CompatFinding[] = [];
  if (!isFirstPartyPackage({ name })) {
    if (apiVersion === undefined) {
      apiFindings.push({
        check: "compatibility",
        message: `package.json checkstack.apiVersion is missing. It states which plugin API generation the plugin was built against, so a host that serves an older one can refuse it with a clear message. Add \`"checkstack": { "apiVersion": ${PLUGIN_API_VERSION} }\`.`,
      });
    } else if (
      typeof apiVersion !== "number" ||
      !Number.isInteger(apiVersion) ||
      apiVersion < 1
    ) {
      apiFindings.push({
        check: "compatibility",
        message: `checkstack.apiVersion ${JSON.stringify(apiVersion)} must be a positive integer (this host serves ${PLUGIN_API_VERSION}).`,
      });
    } else if (apiVersion > PLUGIN_API_VERSION) {
      apiFindings.push({
        check: "compatibility",
        message: `checkstack.apiVersion ${apiVersion} is newer than the plugin API this doctor and its host serve (${PLUGIN_API_VERSION}). Update @checkstack/scripts, or build against the API your host serves.`,
      });
    }
    // A typo such as `checkstack.engine` would pass silently at install.
    const known = new Set(Object.keys(pluginCheckstackBlockSchema.shape));
    for (const key of Object.keys(block)) {
      if (!known.has(key)) {
        apiFindings.push({
          check: "compatibility",
          message: `package.json checkstack.${key} is not a known field (known: ${[...known].join(", ")}). The host ignores it; check for a typo.`,
        });
      }
    }
  }
  const withApi = (findings: CompatFinding[]): CompatFinding[] => [
    ...apiFindings,
    ...findings,
  ];

  if (engines === undefined) {
    if (isFirstPartyPackage({ name })) return [];
    return withApi(finding(
      `package.json checkstack.engines is missing. The host refuses a plugin that does not say which Checkstack versions it supports. Add \`"checkstack": { "engines": "${example}" }\` (the host release line your @checkstack/* dependencies come from).`,
    ));
  }
  if (typeof engines !== "string" || semver.validRange(engines) === null) {
    return withApi(finding(
      `checkstack.engines ${JSON.stringify(engines)} is not a valid semver range. Use a range such as "${example}".`,
    ));
  }
  if (semver.satisfies(FAR_FUTURE_HOST, engines)) {
    return withApi(finding(
      `checkstack.engines "${engines}" has no upper bound, so it claims support for every future host, including ones that break the plugin. Bound it to the host major you built against, e.g. "${example}".`,
    ));
  }
  const release = hostRelease ? releaseCore({ version: hostRelease }) : undefined;
  if (hostRelease && release && !semver.satisfies(release, engines)) {
    return withApi(finding(
      `checkstack.engines "${engines}" excludes Checkstack ${hostRelease}, the release your @checkstack/* dependencies belong to (@checkstack/backend ships with it). A plugin must accept the host it is built against. Set engines to "${example}" or build against the @checkstack/* packages of a release that "${engines}" covers.`,
    ));
  }
  return withApi([]);
}

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
] as const;

/** The vite config files a plugin may build its frontend remote with. */
export const VITE_CONFIG_FILES = [
  "vite.config.ts",
  "vite.config.mts",
  "vite.config.js",
  "vite.config.mjs",
] as const;

/**
 * Check a frontend (or single-package) plugin against the host's shared set.
 *
 * - A declared range of a shared singleton (`react`, `react-dom`,
 *   `react-router`, `@tanstack/react-query`) that cannot overlap the range the
 *   host shares is flagged: the plugin would build and type-check against a
 *   version the host never provides.
 * - A vite config that does not build through `defineFederationRemote` shares
 *   none of the singletons, so the plugin would bundle a second React.
 *
 * @param viteConfig the text of the plugin's vite config, when it has one.
 */
export function auditSharedDeps({
  pkg,
  viteConfig,
  shared = FEDERATION_SHARED,
}: {
  pkg: PackageLike;
  viteConfig?: string;
  shared?: Readonly<Record<string, FederationShare>>;
}): CompatFinding[] {
  const type = pluginPackageTypeSchema.safeParse(
    isRecord(pkg.checkstack) ? pkg.checkstack.type : undefined,
  );
  if (!type.success || !hasFrontendPart({ type: type.data })) return [];

  const findings: CompatFinding[] = [];
  const sections = DEPENDENCY_SECTIONS.map((section) => pkg[section]).filter((block) => isRecord(block));
  const name = typeof pkg.name === "string" ? pkg.name : "";
  const undeclared = Object.entries(shared).filter(
    ([dependency, { requiredVersion }]) =>
      typeof requiredVersion === "string" &&
      !sections.some((section) => dependency in section),
  );
  if (undeclared.length > 0 && !isFirstPartyPackage({ name })) {
    const names = undeclared.map(([dependency]) => dependency).join(", ");
    const ranges = undeclared
      .map(([dependency, { requiredVersion }]) => `"${dependency}": "${String(requiredVersion)}"`)
      .join(", ");
    findings.push({
      check: "shared-deps",
      message: `package.json does not declare ${names}. @checkstack/frontend-api and @checkstack/ui take their copy from your plugin, and the frontend build fails without it. Add to the dependencies: ${ranges}.`,
    });
  }
  for (const section of DEPENDENCY_SECTIONS) {
    const block = pkg[section];
    if (!isRecord(block)) continue;
    for (const [dependency, declared] of Object.entries(block)) {
      const hostRange = shared[dependency]?.requiredVersion;
      // `false` is a first-party package locked to the host (no range to compare).
      if (typeof hostRange !== "string" || typeof declared !== "string") continue;
      if (declared.startsWith("workspace:")) continue;
      if (semver.validRange(declared) === null) {
        findings.push({
          check: "shared-deps",
          message: `${section}.${dependency} "${declared}" is not a valid semver range. The host shares ${dependency} ${hostRange}; declare a range that overlaps it.`,
        });
      } else if (!semver.intersects(declared, hostRange)) {
        findings.push({
          check: "shared-deps",
          message: `${section}.${dependency} "${declared}" can never match the ${dependency} the host shares (${hostRange}). ${dependency} is a Module Federation singleton: the plugin uses the host's copy at runtime, not the one it built against. Set it to "${hostRange}".`,
        });
      }
    }
  }
  if (
    viteConfig !== undefined &&
    !viteConfig.includes("defineFederationRemote")
  ) {
    findings.push({
      check: "shared-deps",
      message: `The vite config does not use \`defineFederationRemote\` from @checkstack/frontend-api/federation, so ${Object.keys(shared).join(", ")} are not shared with the host and the plugin would bundle its own copies (a second React breaks hooks). Use \`export default defineFederationRemote();\`.`,
    });
  }
  return findings;
}

/**
 * A frontend's Module Federation remote name is derived from its package name
 * (`@acme/widget-frontend` -> `acme_widget_frontend`) and the derivation is not
 * injective; the host registers remotes with `force: true`, so two packages with
 * one derived name silently replace each other. Flags every package of
 * `frontendPackages` whose derived name equals another package's in
 * `knownPackages` (the frontends under audit plus the workspace's packages).
 */
export function auditRemoteNames({
  frontendPackages,
  knownPackages = [],
}: {
  frontendPackages: readonly string[];
  knownPackages?: readonly string[];
}): Array<CompatFinding & { package: string }> {
  const all = [...new Set([...frontendPackages, ...knownPackages])];
  const frontends = new Set(frontendPackages);
  return findRemoteNameCollisions({ packageNames: all })
    .flatMap((collision) =>
      collision.packageNames
        .filter((name) => frontends.has(name))
        .map((name) => ({
          check: "shared-deps" as const,
          package: name,
          message: `The frontend remote name of ${name} ("${collision.remoteName}") collides with ${collision.packageNames.filter((other) => other !== name).join(", ")}. The host loads remotes by that derived name, so one frontend would silently replace the other. Rename one of the packages.`,
        })),
    );
}

/**
 * Check a package's own range of every dependency the host shares at runtime
 * ({@link HOST_SHARED_DEPENDENCIES}, `zod`): a range that can never overlap the
 * one the host provides builds and type-checks against a version the host does
 * not run. Applies to every plugin type (a `*-common` carries schemas too).
 */
export function auditHostSharedDeps({
  pkg,
  shared = HOST_SHARED_DEPENDENCIES,
}: {
  pkg: PackageLike;
  shared?: Readonly<Record<string, string>>;
}): CompatFinding[] {
  const findings: CompatFinding[] = [];
  for (const section of DEPENDENCY_SECTIONS) {
    const block = pkg[section];
    if (!isRecord(block)) continue;
    for (const [dependency, declared] of Object.entries(block)) {
      const hostRange = shared[dependency];
      if (hostRange === undefined || typeof declared !== "string") continue;
      if (declared.startsWith("workspace:")) continue;
      if (semver.validRange(declared) === null) {
        findings.push({
          check: "shared-deps",
          message: `${section}.${dependency} "${declared}" is not a valid semver range. The host runs ${dependency} ${hostRange}; declare a range that overlaps it.`,
        });
      } else if (!semver.intersects(declared, hostRange)) {
        findings.push({
          check: "shared-deps",
          message: `${section}.${dependency} "${declared}" can never match the ${dependency} the host runs (${hostRange}). The plugin would be built and type-checked against another major than the one that loads it (a ${dependency} schema of a different major is a different type and runtime). Set it to "${hostRange}".`,
        });
      }
    }
  }
  return findings;
}

/** The text of the first vite config the package directory holds. */
export function readViteConfig({ dir }: { dir: string }): string | undefined {
  for (const file of VITE_CONFIG_FILES) {
    const full = path.join(dir, file);
    if (fs.existsSync(full)) return fs.readFileSync(full, "utf8");
  }
  return undefined;
}
