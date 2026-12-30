/**
 * CI guard: every pending changeset parses for `changeset version`.
 * Usage: bun run check:changesets
 */
import {
  readPendingChangesets,
  readWorkspacePackages,
} from "./changeset-sources";
import {
  findChangesetIssues,
  findPackagesLeftBelowOne,
} from "./check-changesets.logic";

async function main() {
  const packages = await readWorkspacePackages();
  const names = new Set(packages.map((pkg) => pkg.name));
  const pending = await readPendingChangesets();
  const issues = pending.flatMap(({ file, content }) =>
    findChangesetIssues({ file, content, workspacePackages: names }),
  );
  if (issues.length > 0) {
    for (const issue of issues) {
      console.error(`✗ .changeset/${issue.file}: ${issue.message}`);
    }
    throw new Error(
      `${issues.length} malformed changeset entr${issues.length === 1 ? "y" : "ies"}`,
    );
  }
  const leftBelowOne = findPackagesLeftBelowOne({
    packages,
    changesets: pending.map(({ content }) => content),
  });
  if (leftBelowOne.length > 0) {
    // Not an error: `bun run create` makes such a package, and a new plugin has
    // to pass the checks as it was created. `first-stable-release.test.ts` fails
    // for a package that ships.
    console.warn(
      `! Checkstack 1.0 releases every public package as 1.0, but no changeset bumps these major: ${leftBelowOne.join(", ")}. Add them to .changeset/release-1-0-0.md before the release.`,
    );
  }
  console.log(`✓ ${pending.length} changesets are valid.`);
}

await main();
