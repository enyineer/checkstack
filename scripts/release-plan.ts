/**
 * Decides what a run of `release.yml` may do, from the git tags of the
 * repository instead of from what one attempt happened to publish.
 *
 * The git tag `v<version>` is created on the released commit right after the
 * npm publish succeeded, so it says which commit a version IS:
 *
 * - no such tag: the version is not released yet (or an attempt failed
 *   halfway), so a run has to do everything, however much of it is done.
 * - on this commit: this commit is the release, a run repeats or completes it.
 * - on another commit: the version is out. Its image tags and its GitHub release
 *   are never written again from here.
 *
 * Usage (stdin: `git ls-remote --tags` lines, `<sha>\t<ref>`):
 *   bun run scripts/release-plan.ts plan --version 1.0.0 --sha <sha> --ref <ref> \
 *     --event <event> --has-changesets <bool> --unpublished <bool>
 *   bun run scripts/release-plan.ts image-tags --version 1.0.0
 *
 * Runs before any `bun install`, so it imports nothing from node_modules.
 */

import { extractErrorMessage } from "../core/common/src/error-utils.ts";

const STABLE_TAG = /^v(\d+\.\d+\.\d+)$/;

/** Tag name to commit. An annotated tag's peeled `^{}` line wins over its tag object. */
export function parseTagLines({ text }: { text: string }): Map<string, string> {
  const direct = new Map<string, string>();
  const peeled = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([0-9a-f]{40})\s+refs\/tags\/(\S+?)(\^\{\})?$/.exec(
      line.trim(),
    );
    if (!match) continue;
    const [, sha, name, isPeeled] = match;
    (isPeeled ? peeled : direct).set(name, sha);
  }
  return new Map([...direct, ...peeled]);
}

/** Highest stable `v*` version among the tags, optionally below a version. */
export function highestStableVersion({
  tags,
  below,
}: {
  tags: Iterable<string>;
  below?: string;
}): string | undefined {
  const versions = [...tags].flatMap((tag) => {
    const version = STABLE_TAG.exec(tag)?.[1];
    if (version === undefined) return [];
    return below === undefined || Bun.semver.order(version, below) < 0
      ? [version]
      : [];
  });
  return versions.toSorted((a, b) => Bun.semver.order(a, b)).at(-1);
}

export interface ReleasePlan {
  /** Run the npm publish job (behind its approval). */
  publish: boolean;
  /** Also create the git tag, the image tags and the GitHub release. */
  release: boolean;
}

export function planRelease({
  event,
  ref,
  sha,
  version,
  tags,
  hasChangesets,
  unpublished,
}: {
  event: string;
  ref: string;
  sha: string;
  version: string;
  tags: Map<string, string>;
  hasChangesets: boolean;
  unpublished: boolean;
}): ReleasePlan {
  const tag = `v${version}`;
  const releasedAt = tags.get(tag);
  const manual = event === "workflow_dispatch";
  // A refused manual run must be loud: a green run that did nothing would look
  // like a release.
  const refuse = (reason: string): never => {
    const hint =
      releasedAt === undefined
        ? "Start it on main at the commit of the release."
        : `To repeat the release, run: gh workflow run release.yml --ref ${tag}`;
    throw new Error(`${reason} ${hint}`);
  };

  if (manual && ref !== "refs/heads/main" && ref !== `refs/tags/${tag}`) {
    refuse(`${ref} is neither main nor ${tag}, so it cannot be released.`);
  }
  if (hasChangesets) {
    if (manual) {
      refuse(
        `This commit has pending changesets: it holds changes that are not part of ${version}.`,
      );
    }
    return { publish: false, release: false };
  }
  if (releasedAt !== undefined && releasedAt !== sha) {
    if (manual) refuse(`${tag} was released from ${releasedAt}, not from ${sha}.`);
    // A package that is not on npm yet can still be published; the version's
    // images and GitHub release belong to the other commit.
    return { publish: unpublished, release: false };
  }
  return { publish: true, release: true };
}

/** `latest` follows the highest release, so repeating an older one leaves it alone. */
export function imageTags({
  version,
  tags,
}: {
  version: string;
  tags: Map<string, string>;
}): string[] {
  return isLatest({ version, tags }) ? [version, "latest"] : [version];
}

export function isLatest({
  version,
  tags,
}: {
  version: string;
  tags: Map<string, string>;
}): boolean {
  const highest = highestStableVersion({ tags: tags.keys() });
  return highest === undefined || Bun.semver.order(version, highest) >= 0;
}

function readFlag({ args, name }: { args: string[]; name: string }): string {
  const value = args[args.indexOf(`--${name}`) + 1];
  if (!args.includes(`--${name}`) || value === undefined || value === "") {
    throw new Error(`--${name} is required`);
  }
  return value;
}

function readBoolean({ args, name }: { args: string[]; name: string }): boolean {
  const value = readFlag({ args, name });
  if (value !== "true" && value !== "false") {
    throw new Error(`--${name} must be true or false (got ${value})`);
  }
  return value === "true";
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const tags = parseTagLines({ text: await Bun.stdin.text() });
  // The repository always has release tags, so an empty list is a failed read,
  // and "not released yet" must never be concluded from one.
  if (tags.size === 0) throw new Error("No git tags on stdin.");
  const version = readFlag({ args, name: "version" });
  if (command === "image-tags") {
    console.log(imageTags({ version, tags }).join("\n"));
    return;
  }
  if (command !== "plan") throw new Error(`Unknown command ${command}`);
  const plan = planRelease({
    event: readFlag({ args, name: "event" }),
    ref: readFlag({ args, name: "ref" }),
    sha: readFlag({ args, name: "sha" }),
    version,
    tags,
    hasChangesets: readBoolean({ args, name: "has-changesets" }),
    unpublished: readBoolean({ args, name: "unpublished" }),
  });
  console.log(`publish=${plan.publish}`);
  console.log(`release=${plan.release}`);
  console.log(`latest=${isLatest({ version, tags })}`);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(`::error::${extractErrorMessage(error)}`);
    process.exitCode = 1;
  }
}
