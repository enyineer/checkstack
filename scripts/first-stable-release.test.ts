import { expect, test } from "bun:test";
import {
  readPendingChangesets,
  readWorkspacePackages,
} from "./changeset-sources";
import { findPackagesLeftBelowOne } from "./check-changesets.logic";

// `check:changesets` only warns about this, so that a plugin passes the checks
// as `bun run create` made it. A package that ships has to be on the list.
test("no public package stays on 0.x in the 1.0 release", async () => {
  const [packages, changesets] = await Promise.all([
    readWorkspacePackages(),
    readPendingChangesets(),
  ]);
  // A `major` bump for each package named here belongs in
  // .changeset/release-1-0-0.md.
  expect(
    findPackagesLeftBelowOne({
      packages,
      changesets: changesets.map(({ content }) => content),
    }),
  ).toEqual([]);
});
