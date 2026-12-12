import { describe, expect, it } from "bun:test";

import {
  BACKSTAGE_CHANNEL_STRATEGY_ID,
  BACKSTAGE_VOUCHED_LABEL,
  identityLinkLabel,
  isProvenIdentityLink,
  normalizeDirectoryKey,
  planDirectoryMatches,
} from "./identity";

describe("identity link method", () => {
  it("pins the Backstage channel strategy id (the personal-identity store key)", () => {
    // The `<pluginId>.<strategyId>` of the notification-backstage channel; a
    // rename on either side would silently disconnect the identity wiring.
    expect(BACKSTAGE_CHANNEL_STRATEGY_ID).toBe("notification-backstage.backstage");
  });

  it("treats only the OAuth connect as proof by the person", () => {
    expect(isProvenIdentityLink({ method: "oauth" })).toBe(true);
    expect(isProvenIdentityLink({ method: "same-idp" })).toBe(false);
    expect(isProvenIdentityLink({ method: "directory" })).toBe(false);
  });

  it("labels a vouched link by its one phrase", () => {
    expect(identityLinkLabel({ method: "oauth" })).toBe("connected");
    expect(identityLinkLabel({ method: "directory" })).toBe(BACKSTAGE_VOUCHED_LABEL);
  });
});

describe("normalizeDirectoryKey", () => {
  it("canonicalizes case and spacing", () => {
    expect(normalizeDirectoryKey({ key: "  UID=Jane.Doe,OU=People " })).toBe(
      "uid=jane.doe,ou=people",
    );
  });
});

describe("planDirectoryMatches (dry run)", () => {
  it("matches a 1:1 key, never an ambiguous one, and counts the rest", () => {
    const plan = planDirectoryMatches({
      checkstack: [
        { userId: "u1", key: "uid=jane" },
        { userId: "u2", key: "uid=sam" },
        { userId: "u3", key: "uid=dup" },
      ],
      backstage: [
        { userRef: "user:default/jane", key: "UID=Jane" },
        { userRef: "user:default/sam", key: "uid=sam" },
        { userRef: "user:default/dup-a", key: "uid=dup" },
        { userRef: "user:default/dup-b", key: "uid=dup" },
        { userRef: "user:default/ghost", key: "uid=ghost" },
      ],
    });
    expect(plan.matched.map((entry) => entry.userRef)).toEqual([
      "user:default/jane",
      "user:default/sam",
    ]);
    expect(plan.ambiguous).toHaveLength(1);
    expect(plan.ambiguous[0]?.key).toBe("uid=dup");
    expect(plan.unmatchedBackstage).toEqual([
      "user:default/dup-a",
      "user:default/dup-b",
      "user:default/ghost",
    ]);
    expect(plan.unmatchedCheckstack).toEqual(["u3"]);
  });
});
