import { describe, expect, it } from "bun:test";

import { planDirectoryMatches } from "@checkstack/backstage-common";

import {
  filterMatchesAgainstPlan,
  previewIdentityMapping,
  type IdentityMappingAuthPort,
  type IdentityMappingCatalogPort,
} from "./identity-mapping";

function catalog(entries: Array<{ userRef: string; key: string }>): IdentityMappingCatalogPort {
  return {
    async listUserKeys() {
      return entries;
    },
  };
}

function auth(entries: Array<{ userId: string; key: string }>): IdentityMappingAuthPort {
  return {
    async listAccountKeys() {
      return entries.map((entry) => ({
        ...entry,
        name: `Name of ${entry.userId}`,
        email: `${entry.userId}@acme.dev`,
      }));
    },
  };
}

describe("identity mapping dry run", () => {
  it("matches a key present once on each side and reports the counts", async () => {
    const preview = await previewIdentityMapping({
      catalog: catalog([
        { userRef: "user:default/jane", key: "uid=jane,ou=people,dc=acme" },
        { userRef: "user:default/ghost", key: "uid=ghost,ou=people,dc=acme" },
      ]),
      providerId: "p1",
      method: "directory",
      auth: auth([{ userId: "u-jane", key: "UID=JANE,OU=PEOPLE,DC=ACME" }]),
      backstageKey: "backstage.io/ldap-dn",
      checkstackProvider: "ldap",
    });
    expect(preview.counts).toEqual({ matched: 1, noAccount: 1, ambiguous: 0 });
    expect(preview.method).toBe("directory");
    expect(preview.matched[0]).toMatchObject({ userRef: "user:default/jane", userId: "u-jane" });
    // Nobody can confirm an id: every match says whose account it is.
    expect(preview.matched.map((match) => match.account)).toEqual([
      { userId: "u-jane", name: "Name of u-jane", email: "u-jane@acme.dev" },
    ]);
    expect(preview.unmatchedBackstage).toEqual(["user:default/ghost"]);
    expect(preview.summary).toBe("1 matched, 1 without an account, 0 keys shared by several people");
  });

  it("labels a same-IdP dry run and matches the shared provider subject", async () => {
    const preview = await previewIdentityMapping({
      catalog: catalog([{ userRef: "user:default/jane", key: "sub-123" }]),
      providerId: "p1",
      method: "same-idp",
      auth: auth([{ userId: "u-jane", key: "sub-123" }]),
      backstageKey: "backstage.io/oidc-sub",
      checkstackProvider: "oidc",
    });
    expect(preview.method).toBe("same-idp");
    expect(preview.matched[0]).toMatchObject({ userRef: "user:default/jane", userId: "u-jane" });
  });

  it("never links a key present more than once on either side", async () => {
    const preview = await previewIdentityMapping({
      catalog: catalog([
        { userRef: "user:default/a", key: "uid=bob,ou=people,dc=acme" },
        { userRef: "user:default/b", key: "uid=bob,ou=people,dc=acme" },
      ]),
      providerId: "p1",
      method: "directory",
      auth: auth([
        { userId: "u1", key: "uid=bob,ou=people,dc=acme" },
        { userId: "u2", key: "uid=bob,ou=people,dc=acme" },
      ]),
      backstageKey: "backstage.io/ldap-dn",
      checkstackProvider: "ldap",
    });
    expect(preview.counts).toEqual({ matched: 0, noAccount: 0, ambiguous: 1 });
    expect(preview.matched).toEqual([]);
    expect(preview.ambiguous[0]?.accounts.map((account) => account.name)).toEqual([
      "Name of u1",
      "Name of u2",
    ]);
    expect(preview.ambiguous[0]?.key).toBe("uid=bob,ou=people,dc=acme");
  });
});

describe("filterMatchesAgainstPlan", () => {
  it("drops a client-supplied match the matcher would call ambiguous", () => {
    const plan = planDirectoryMatches({
      checkstack: [{ userId: "u1", key: "bob" }],
      backstage: [
        { userRef: "user:default/a", key: "bob" },
        { userRef: "user:default/b", key: "bob" },
      ],
    });
    const matches = [
      { userRef: "user:default/a", userId: "u1", key: "bob" },
      { userRef: "user:default/b", userId: "u1", key: "bob" },
    ];
    expect(filterMatchesAgainstPlan({ matches, plan })).toEqual([]);
  });

  it("keeps a match the plan confirms 1:1", () => {
    const plan = planDirectoryMatches({
      checkstack: [{ userId: "u1", key: "alice" }],
      backstage: [{ userRef: "user:default/alice", key: "alice" }],
    });
    const matches = [{ userRef: "user:default/alice", userId: "u1", key: "alice" }];
    expect(filterMatchesAgainstPlan({ matches, plan })).toEqual(matches);
  });
});
