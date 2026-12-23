import { describe, expect, it } from "bun:test";
import { ACCESS_FACT_PROCEDURES, authContract } from "./rpc-contract";

/**
 * Rolling upgrade: a browser of the previous release (v1.0.0-rc.18) is served
 * by this release's backend for as long as the upgrade takes. It reads its
 * access facts with exactly these procedures, so every one of them keeps
 * answering. `myTeamGrantTypes` is the only addition, and an old browser never
 * asks for it; a new browser against an old backend is covered by
 * `core/auth-frontend/src/hooks/useTeamGrants.mixed-version.test.tsx`, and the
 * agreement of the old and the new answers by
 * `core/auth-backend/src/relation-tuple-store-grant-types.it.test.ts`.
 */
const READ_BY_THE_PREVIOUS_RELEASE = [
  "getMyAccessRules",
  "myManageableTypes",
  "myAccessibleTypes",
  "canCreate",
  "listMyAccessibleResources",
] as const;

describe("access facts across releases", () => {
  it("serves every procedure the previous release's frontend reads", () => {
    for (const name of READ_BY_THE_PREVIOUS_RELEASE) {
      expect(Object.keys(authContract)).toContain(name);
    }
  });

  it("the new fact is an addition: no access fact was renamed away", () => {
    expect(ACCESS_FACT_PROCEDURES).toContain("myTeamGrantTypes");
    expect(Object.keys(authContract)).toContain("myTeamGrantTypes");
  });
});
