/**
 * Versions every changed package as a release candidate, in place. Runs in CI
 * on a throwaway checkout (release-candidate.yml); nothing it writes is
 * committed.
 *
 * Same steps as `bun run version-packages`, but `changeset version` runs in
 * snapshot mode so each bumped package gets `<next version>-rc.<n>` (see
 * `snapshot` in `.changeset/config.json`). The Checkstack release version that
 * comes out must equal the requested one, so a tag cannot name a version the
 * pending changesets do not produce.
 *
 * Usage: bun run version-release-candidate 1.0.0-rc.1
 */
import path from "node:path";
import { $ } from "bun";

function isNumber(part: string): boolean {
  return part !== "" && [...part].every((char) => char >= "0" && char <= "9");
}

export function parseCandidateVersion({ args }: { args: string[] }): {
  version: string;
  snapshotTag: string;
} {
  const version = args[0] ?? "";
  const dash = version.indexOf("-");
  const core = dash === -1 ? "" : version.slice(0, dash);
  const snapshotTag = dash === -1 ? "" : version.slice(dash + 1);
  const coreParts = core.split(".");
  const tagParts = snapshotTag.split(".");
  const valid =
    coreParts.length === 3 &&
    coreParts.every((part) => isNumber(part)) &&
    tagParts.length === 2 &&
    tagParts[0] === "rc" &&
    isNumber(tagParts[1] ?? "");
  if (!valid) {
    throw new Error(
      `Expected a candidate version like 1.0.0-rc.1 (got ${version || "nothing"})`,
    );
  }
  return { version, snapshotTag };
}

async function main() {
  const { version, snapshotTag } = parseCandidateVersion({
    args: process.argv.slice(2),
  });
  await $`bun run scripts/inject-release.ts`;
  await $`bunx changeset version --snapshot ${snapshotTag}`;
  await $`bun install --lockfile-only`;
  await $`bun run scripts/generate-sdk.ts`;
  await $`bun run scripts/generate-docs-index.ts`;
  await $`bun run scripts/generate-release-version.ts`;

  const release = (await Bun.file(
    path.join(import.meta.dirname, "..", "core", "release", "package.json"),
  ).json()) as { version: string };
  if (release.version !== version) {
    throw new Error(
      `The pending changesets make Checkstack ${release.version}, not ${version}. Tag v${release.version} instead.`,
    );
  }
  console.log(`✓ Versioned the release candidate ${version}.`);
}

if (import.meta.main) {
  await main();
}
