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
import {
  hasFrontendPart,
  isFirstPartyPackage,
  pluginPackageTypeSchema,
} from "@checkstack/common";
import {
  FEDERATION_SHARED,
  type FederationShare,
} from "@checkstack/frontend-api/federation-shared";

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
    ? `^${releaseCore({ version: hostRelease })?.split(".")[0] ?? "1"}.0.0`
    : "^1.0.0";
  const finding = (message: string): CompatFinding[] => [
    { check: "compatibility", message },
  ];

  if (engines === undefined) {
    if (isFirstPartyPackage({ name })) return [];
    return finding(
      `package.json checkstack.engines is missing. The host refuses a plugin that does not say which Checkstack versions it supports. Add \`"checkstack": { "engines": "${example}" }\` (the host release major your @checkstack/* dependencies come from).`,
    );
  }
  if (typeof engines !== "string" || semver.validRange(engines) === null) {
    return finding(
      `checkstack.engines ${JSON.stringify(engines)} is not a valid semver range. Use a range such as "${example}".`,
    );
  }
  if (semver.satisfies(FAR_FUTURE_HOST, engines)) {
    return finding(
      `checkstack.engines "${engines}" has no upper bound, so it claims support for every future host, including ones that break the plugin. Bound it to the host major you built against, e.g. "${example}".`,
    );
  }
  const release = hostRelease ? releaseCore({ version: hostRelease }) : undefined;
  if (hostRelease && release && !semver.satisfies(release, engines)) {
    return finding(
      `checkstack.engines "${engines}" excludes Checkstack ${hostRelease}, the release your @checkstack/* dependencies belong to (@checkstack/backend ships with it). A plugin must accept the host it is built against. Set engines to "${example}" or build against the @checkstack/* packages of a release that "${engines}" covers.`,
    );
  }
  return [];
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

/** The text of the first vite config the package directory holds. */
export function readViteConfig({ dir }: { dir: string }): string | undefined {
  for (const file of VITE_CONFIG_FILES) {
    const full = path.join(dir, file);
    if (fs.existsSync(full)) return fs.readFileSync(full, "utf8");
  }
  return undefined;
}
