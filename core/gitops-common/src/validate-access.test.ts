import { describe, expect, it } from "bun:test";
import { gitopsAccess } from "./access";
import { gitopsCapabilities } from "./capabilities";
import { gitopsContract } from "./rpc-contract";

describe("kind registry authoring access", () => {
  it("lets every user, including team-scoped managers, read kinds and validate", () => {
    // Default rules are granted to everyone; a team-only manager holds no
    // global provider rule, so these must not depend on it.
    expect(gitopsCapabilities.viewProvenance.rules).toContain(gitopsAccess.kinds.read);
    for (const procedure of [
      gitopsContract.listKinds,
      gitopsContract.getKind,
      gitopsContract.getKindVariant,
      gitopsContract.validateManifest,
    ]) {
      const access = procedure["~orpc"].meta.access as unknown[];
      expect(access).toEqual([gitopsAccess.kinds.read]);
    }
  });
});
