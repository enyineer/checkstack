/**
 * Custom publish script for Changesets + Bun
 *
 * This script replaces `changeset publish` to use `bun publish` instead of `npm publish`.
 * `bun publish` properly resolves `workspace:*` protocol references to actual version numbers,
 * which `npm publish` does not understand.
 *
 * Usage:
 *   bun run scripts/publish-packages.ts           # Publish packages
 *   bun run scripts/publish-packages.ts --dry-run # Show what would be published without publishing
 */

import { readdir } from "node:fs/promises";
import path from "node:path";
import { $ } from "bun";
import semver from "semver";
import { z } from "zod";
import { extractErrorMessage } from "../core/common/src/error-utils.ts";
import { highestStableVersion } from "./release-plan.ts";

export interface PackageJson {
  name: string;
  version: string;
  private?: boolean;
}

export interface PublishResult {
  name: string;
  version: string;
  success: boolean;
  error?: string;
}

export interface PackageInfo {
  dir: string;
  pkg: PackageJson;
  npmVersion: string | undefined;
  status: "new" | "update" | "up-to-date" | "private" | "ahead-of-local";
}

/**
 * `--dry-run` and `--tag <name>`. A dist-tag publishes a pre-release (e.g. a
 * release candidate under `rc`) without moving npm's `latest`, and creates no
 * git tags. `latest` itself is refused: that is what a plain publish does.
 */
export function parsePublishArgs({ args }: { args: string[] }): {
  dryRun: boolean;
  distTag?: string;
} {
  const dryRun = args.includes("--dry-run");
  const tagIndex = args.indexOf("--tag");
  if (tagIndex === -1) return { dryRun };
  const distTag = args[tagIndex + 1];
  if (!distTag || !/^[a-z][a-z0-9-]*$/.test(distTag) || distTag === "latest") {
    throw new Error(
      `--tag needs a dist-tag name other than "latest" (got ${distTag ?? "nothing"})`,
    );
  }
  return { dryRun, distTag };
}

export function buildPublishArgs({ distTag }: { distTag?: string }): string[] {
  // A version that is already on npm (an earlier attempt whose answer got lost)
  // is what we want, not a failure.
  const args = ["--access", "public", "--tolerate-republish"];
  return distTag ? [...args, "--tag", distTag] : args;
}

export async function getPackageDirectories({
  rootDir,
}: {
  rootDir: string;
}): Promise<string[]> {
  const workspaceDirs = ["core", "plugins"];
  const packageDirs: string[] = [];

  for (const wsDir of workspaceDirs) {
    const wsPath = path.join(rootDir, wsDir);
    const entries = await readdir(wsPath, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith("_")) {
        packageDirs.push(path.join(wsPath, entry.name));
      }
    }
  }

  return packageDirs;
}

export async function getPackageJson({
  dir,
}: {
  dir: string;
}): Promise<PackageJson | undefined> {
  const pkgPath = path.join(dir, "package.json");
  const file = Bun.file(pkgPath);

  if (!(await file.exists())) {
    return undefined;
  }

  return file.json();
}

/** What npm holds of a package: the `latest` version and every published one. */
export interface NpmPackage {
  latest: string;
  versions: string[];
}

export type NpmView = (props: {
  packageName: string;
}) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

const npmView: NpmView = async ({ packageName }) => {
  const result = await $`npm view ${packageName} version versions --json`
    .quiet()
    .nothrow();
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
};

const npmViewSchema = z.object({
  version: z.string(),
  // npm prints a list of one as a plain string.
  versions: z.union([z.string().transform((one) => [one]), z.array(z.string())]),
});
const npmErrorSchema = z.object({ error: z.object({ code: z.string() }) });

function parseJson({ text }: { text: string }): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Looks a package up on npm. `undefined` means npm ANSWERED that it does not
 * exist (E404). Any other failure is retried and then thrown: taking it for
 * "not on npm yet" would publish an already published version again and stop
 * the release halfway.
 */
export async function getNpmPackage({
  packageName,
  view = npmView,
  retryDelaysMs = [2000, 10_000],
}: {
  packageName: string;
  view?: NpmView;
  retryDelaysMs?: number[];
}): Promise<NpmPackage | undefined> {
  for (let attempt = 0; ; attempt++) {
    const { exitCode, stdout, stderr } = await view({ packageName });
    const json = parseJson({ text: stdout });
    const found = npmViewSchema.safeParse(json);
    if (exitCode === 0 && found.success) {
      return { latest: found.data.version, versions: found.data.versions };
    }
    const failure = npmErrorSchema.safeParse(json);
    if (failure.success && failure.data.error.code === "E404") return undefined;

    const delay = retryDelaysMs[attempt];
    if (delay === undefined) {
      throw new Error(
        `Could not look up ${packageName} on npm (exit ${exitCode}): ${stderr.trim() || stdout.trim() || "no output"}`,
      );
    }
    await Bun.sleep(delay);
  }
}

export function determinePackageStatus({
  pkg,
  npmVersion,
  publishedVersions = [],
}: {
  pkg: PackageJson;
  npmVersion: string | undefined;
  /** Every version on npm: a version can be out without being `latest`. */
  publishedVersions?: string[];
}): PackageInfo["status"] {
  if (pkg.private) {
    return "private";
  }
  if (npmVersion === undefined) {
    return "new";
  }
  if (npmVersion === pkg.version || publishedVersions.includes(pkg.version)) {
    return "up-to-date";
  }
  // Use semver to properly compare versions
  if (semver.gt(pkg.version, npmVersion)) {
    return "update";
  }
  // npm has a newer version than local - don't publish
  return "ahead-of-local";
}

/**
 * Detects whether the given package opts into runtime-plugin packing by
 * declaring a `pack` script. When yes, we run `plugin-pack --validate-only`
 * before publishing so every release dogfoods the same
 * `installPackageMetadataSchema` validator the runtime plugin installer
 * uses on incoming tarballs. Catches missing `description` / `author` /
 * `license` / `checkstack.pluginId` etc. before they hit npm.
 *
 * We call the LOCAL plugin-pack source rather than `bunx @checkstack/scripts`
 * for two reasons:
 *   1. Avoid the chicken-and-egg where the release that *introduces* a
 *      validation change runs against the previous npm version, leaving a
 *      one-release lag for rule changes to take effect.
 *   2. Unblock releases when the currently-published @checkstack/scripts
 *      has a broken transitive dep tree (which is the bug this fix-pr is
 *      shipping). Without this, the publish job can't recover from a bad
 *      published CLI without manual intervention.
 *
 * External plugin authors still `bunx @checkstack/scripts plugin-pack`
 * normally; they get whatever version they pin, unaffected by CI.
 */
async function validatePluginPackageMetadata({
  dir,
  pkg,
  rootDir,
}: {
  dir: string;
  pkg: PackageJson & { scripts?: Record<string, string> };
  rootDir: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!pkg.scripts?.pack) {
    return { ok: true };
  }
  const pluginPackPath = path.join(
    rootDir,
    "core/scripts/src/commands/plugin-pack.ts",
  );
  try {
    await $`bun run ${pluginPackPath} --validate-only --cwd ${dir}`.quiet();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: extractErrorMessage(error) };
  }
}

export async function publishPackage({
  dir,
  dryRun,
  rootDir,
  distTag,
}: {
  dir: string;
  dryRun: boolean;
  rootDir: string;
  /** npm dist-tag to publish under (e.g. `rc`). Unset = npm's `latest`. */
  distTag?: string;
}): Promise<PublishResult> {
  const pkg = await getPackageJson({ dir });

  if (!pkg) {
    return {
      name: "unknown",
      version: "unknown",
      success: false,
      error: "No package.json found",
    };
  }

  // Dogfood the metadata validator on every plugin publish. Non-plugin
  // packages (no `pack` script) skip validation.
  const validation = await validatePluginPackageMetadata({
    dir,
    pkg: pkg as PackageJson & { scripts?: Record<string, string> },
    rootDir,
  });
  if (!validation.ok) {
    return {
      name: pkg.name,
      version: pkg.version,
      success: false,
      error: `plugin-pack validation failed: ${validation.error}`,
    };
  }

  if (dryRun) {
    return { name: pkg.name, version: pkg.version, success: true };
  }

  try {
    // Use bun publish which resolves workspace:* to actual versions
    await $`bun publish ${buildPublishArgs({ distTag })}`.cwd(dir);

    // Output in the format changesets action expects to detect published packages
    // The action parses stdout for: /New tag:\s+(@[^/]+\/[^@]+|[^/]+)@([^\s]+)/
    console.log(`New tag: ${pkg.name}@${pkg.version}`);

    return { name: pkg.name, version: pkg.version, success: true };
  } catch (error) {
    const message = extractErrorMessage(error);
    return {
      name: pkg.name,
      version: pkg.version,
      success: false,
      error: message,
    };
  }
}

export async function discoverPackages({
  rootDir,
  view,
}: {
  rootDir: string;
  view?: NpmView;
}): Promise<PackageInfo[]> {
  const packageDirs = await getPackageDirectories({ rootDir });
  const packages: PackageInfo[] = [];

  for (const dir of packageDirs) {
    const pkg = await getPackageJson({ dir });
    if (!pkg) continue;

    const onNpm = pkg.private
      ? undefined
      : await getNpmPackage({ packageName: pkg.name, view });
    const npmVersion = onNpm?.latest;
    const status = determinePackageStatus({
      pkg,
      npmVersion,
      publishedVersions: onNpm?.versions,
    });

    packages.push({ dir, pkg, npmVersion, status });
  }

  return packages;
}

/**
 * The packages whose version changed since the previous release, i.e. the ones
 * this release publishes. Compared with the git tag of that release; without
 * one nothing is known and the answer is empty.
 */
async function packagesOfThisRelease({
  rootDir,
  packages,
}: {
  rootDir: string;
  packages: PackageInfo[];
}): Promise<PackageInfo[]> {
  const release = await getPackageJson({
    dir: path.join(rootDir, "core", "release"),
  });
  if (!release) return [];
  const releaseTags = await $`git tag --list "v*"`.cwd(rootDir).quiet().text();
  const previous = highestStableVersion({
    tags: releaseTags.split("\n"),
    below: release.version,
  });
  if (previous === undefined) return [];

  const changed: PackageInfo[] = [];
  for (const pkgInfo of packages) {
    const file = path.relative(
      rootDir,
      path.join(pkgInfo.dir, "package.json"),
    );
    const before = await $`git show ${`v${previous}:${file}`}`
      .cwd(rootDir)
      .quiet()
      .nothrow();
    const parsed = z
      .object({ version: z.string() })
      .safeParse(parseJson({ text: before.stdout.toString() }));
    // Missing there: a package that is new in this release.
    if (!parsed.success || parsed.data.version !== pkgInfo.pkg.version) {
      changed.push(pkgInfo);
    }
  }
  return changed;
}

/**
 * Creates and pushes the `<package>@<version>` git tags: of every package just
 * published, and of the packages of this release that an earlier attempt
 * published without getting its tags to the remote.
 */
export async function pushPackageTags({
  rootDir,
  published,
  packages,
}: {
  rootDir: string;
  published: PublishResult[];
  packages: PackageInfo[];
}): Promise<string[]> {
  const earlier = await packagesOfThisRelease({
    rootDir,
    packages: packages.filter((p) => p.status === "up-to-date"),
  });
  const existing = await $`git tag --list`.cwd(rootDir).quiet().text();
  const known = new Set(existing.split("\n"));
  const tags = [...published, ...earlier.map((p) => p.pkg)]
    .map(({ name, version }) => `${name}@${version}`)
    .filter((tag) => !known.has(tag));
  if (tags.length === 0) return [];

  for (const tag of tags) await $`git tag ${tag}`.cwd(rootDir).quiet();
  const refs = tags.map((tag) => `refs/tags/${tag}`);
  await $`git push origin ${refs}`.cwd(rootDir);
  return tags;
}

export async function runPublish({
  rootDir,
  dryRun,
  distTag,
  view,
  publish = publishPackage,
}: {
  rootDir: string;
  dryRun: boolean;
  distTag?: string;
  view?: NpmView;
  publish?: typeof publishPackage;
}): Promise<{ successful: PublishResult[]; failed: PublishResult[] }> {
  if (dryRun) {
    console.log("🧪 DRY RUN MODE - No packages will be published\n");
  }

  console.log("🔍 Finding packages to publish...\n");

  const packages = await discoverPackages({ rootDir, view });
  const packagesToPublish: PackageInfo[] = [];

  for (const pkgInfo of packages) {
    switch (pkgInfo.status) {
      case "private": {
        console.log(`⏭️  Skipping private package: ${pkgInfo.pkg.name}`);
        break;
      }
      case "up-to-date": {
        console.log(
          `✅ Already published: ${pkgInfo.pkg.name}@${pkgInfo.pkg.version}`,
        );
        break;
      }
      case "update": {
        console.log(
          `📦 Needs update: ${pkgInfo.pkg.name} (npm: ${pkgInfo.npmVersion} → local: ${pkgInfo.pkg.version})`,
        );
        packagesToPublish.push(pkgInfo);
        break;
      }
      case "new": {
        console.log(
          `🆕 New package: ${pkgInfo.pkg.name}@${pkgInfo.pkg.version}`,
        );
        packagesToPublish.push(pkgInfo);
        break;
      }
      case "ahead-of-local": {
        console.log(
          `⚠️  npm is ahead: ${pkgInfo.pkg.name} (npm: ${pkgInfo.npmVersion} > local: ${pkgInfo.pkg.version})`,
        );
        break;
      }
    }
  }

  if (packagesToPublish.length === 0) {
    console.log("\n✨ All packages are up to date!");
  } else {
    const action = dryRun ? "Would publish" : "Publishing";
    console.log(`\n📤 ${action} ${packagesToPublish.length} package(s)...\n`);
  }

  const results: PublishResult[] = [];

  for (const { dir, pkg } of packagesToPublish) {
    const verb = dryRun ? "Would publish" : "Publishing";
    console.log(`${verb} ${pkg.name}@${pkg.version}...`);
    const result = await publish({ dir, dryRun, rootDir, distTag });
    results.push(result);

    if (result.success) {
      const msg = dryRun ? "Would be published" : "Published successfully";
      console.log(`  ✅ ${msg}\n`);
    } else {
      console.log(`  ❌ Failed: ${result.error}\n`);
    }
  }

  const successful = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);

  // Also when some packages failed: the others are on npm for good. A dist-tagged
  // (pre-release) publish gets no per-package git tags.
  if (!dryRun && !distTag) {
    const tags = await pushPackageTags({
      rootDir,
      published: successful,
      packages,
    });
    console.log(`🏷️  Pushed ${tags.length} git tag(s)`);
  }

  return { successful, failed };
}

async function main() {
  const { dryRun, distTag } = parsePublishArgs({
    args: process.argv.slice(2),
  });
  const rootDir = path.join(import.meta.dirname, "..");

  const { successful, failed } = await runPublish({
    rootDir,
    dryRun,
    distTag,
  });

  // Summary
  console.log("\n📊 Summary:");
  console.log(
    `  ✅ ${dryRun ? "Would publish" : "Published"}: ${successful.length}`,
  );
  console.log(`  ❌ Failed: ${failed.length}`);

  if (failed.length > 0) {
    console.log("\nFailed packages:");
    for (const f of failed) {
      console.log(`  - ${f.name}@${f.version}: ${f.error}`);
    }
    throw new Error(`Failed to publish ${failed.length} package(s)`);
  }
}

// Only run main if this is the entry point
if (import.meta.main) {
  await main();
}
