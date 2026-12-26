#!/usr/bin/env bun
/**
 * Picks the next release candidate version for release-candidate.yml.
 *
 * The workflow is started by hand (`workflow_dispatch`) and creates the git tag
 * only AFTER the images are tested and published, so the number is computed
 * from the tags that exist, not typed into a tag by the maintainer.
 *
 *   gh api --paginate .../git/matching-refs/tags/v --jq '.[].ref' \
 *     | bun run scripts/next-release-candidate.ts [--version 1.0.0] [--rc 3]
 *
 * Reads tag refs (`refs/tags/v1.0.0-rc.2` or `v1.0.0-rc.2`) from stdin and
 * prints `version=1.0.0-rc.3` and `tag=v1.0.0-rc.3` lines.
 */

const RC_TAG = /^v(\d+\.\d+\.\d+)-rc\.(\d+)$/;
const CORE_VERSION = /^\d+\.\d+\.\d+$/;

function compareCore({ a, b }: { a: string; b: string }): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function nextCandidate({
  tags,
  version,
  rc,
}: {
  /** Existing tag names (a `refs/tags/` prefix is tolerated). */
  tags: string[];
  /** Checkstack version without the rc suffix. Default: base of the newest rc tag. */
  version?: string;
  /** Explicit candidate number. Default: the next free one. */
  rc?: number;
}): { version: string; tag: string } {
  const names = new Set(tags.map((tag) => tag.replace(/^refs\/tags\//, "")));
  const candidates: { core: string; rc: number }[] = [];
  for (const name of names) {
    const match = RC_TAG.exec(name);
    if (match) candidates.push({ core: match[1] ?? "", rc: Number(match[2]) });
  }

  let core = version;
  if (core === undefined) {
    const newest = candidates
      .map((candidate) => candidate.core)
      .toSorted((a, b) => compareCore({ a, b }))
      .at(-1);
    if (newest === undefined) {
      throw new Error(
        "No release candidate tag exists yet: pass the Checkstack version (for example 1.0.0).",
      );
    }
    if (names.has(`v${newest}`)) {
      throw new Error(
        `v${newest} is already released: pass the version of the next release (for example the next minor).`,
      );
    }
    core = newest;
  } else if (!CORE_VERSION.test(core)) {
    throw new Error(`Version must look like 1.0.0 (got ${core})`);
  }

  const used = candidates
    .filter((candidate) => candidate.core === core)
    .map((candidate) => candidate.rc);
  const number = rc ?? Math.max(0, ...used) + 1;
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Candidate number must be a positive integer (got ${rc})`);
  }
  const tag = `v${core}-rc.${number}`;
  if (names.has(tag)) {
    throw new Error(`${tag} already exists: pick another candidate number.`);
  }
  return { version: `${core}-rc.${number}`, tag };
}

async function main() {
  const args = process.argv.slice(2);
  const read = (flag: string): string | undefined => {
    const index = args.indexOf(flag);
    const value = index === -1 ? undefined : args[index + 1];
    return value === undefined || value === "" ? undefined : value;
  };
  const rcArg = read("--rc");
  const input = await Bun.stdin.text();
  const tags = input
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const { version, tag } = nextCandidate({
    tags,
    version: read("--version"),
    rc: rcArg === undefined ? undefined : Number(rcArg),
  });
  console.log(`version=${version}`);
  console.log(`tag=${tag}`);
}

if (import.meta.main) {
  await main();
}
