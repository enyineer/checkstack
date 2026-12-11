import { describe, expect, it } from "bun:test";
import {
  matchPeople,
  personMatchKey,
  planLegacyGuess,
  reconcileIdentities,
  type DirectoryCandidate,
  type IdentityRowState,
} from "./identity-match";

const entry = (
  ref: string,
  email?: string,
): DirectoryCandidate<{ ref: string }> => ({
  address: { ref },
  addressKey: ref,
  value: email?.toLowerCase(),
});

const RULE = "email:spec.profile.email";

describe("personMatchKey", () => {
  it("only matches a verified, real email in email mode", () => {
    const base = { mode: "email" as const, email: " Jane@Acme.com " };
    expect(
      personMatchKey({ ...base, emailVerified: true, emailIsPlaceholder: false }),
    ).toBe("jane@acme.com");
    expect(
      personMatchKey({ ...base, emailVerified: false, emailIsPlaceholder: false }),
    ).toBeUndefined();
    expect(
      personMatchKey({
        mode: "email",
        email: "jane@ldap.local",
        emailVerified: true,
        emailIsPlaceholder: true,
      }),
    ).toBeUndefined();
  });

  it("uses the sign-in account id in account mode, whatever the email", () => {
    expect(
      personMatchKey({
        mode: "account",
        email: "x@y.z",
        emailVerified: false,
        emailIsPlaceholder: true,
        accountId: "JDoe",
      }),
    ).toBe("jdoe");
    expect(
      personMatchKey({
        mode: "account",
        email: "x@y.z",
        emailVerified: true,
        emailIsPlaceholder: false,
      }),
    ).toBeUndefined();
  });
});

describe("matchPeople", () => {
  it("suggests a unique match", () => {
    const { matches, conflicts } = matchPeople({
      people: [{ userId: "u1", key: "jane@acme.com" }],
      candidates: [entry("user:default/jane", "jane@acme.com"), entry("user:default/bob", "bob@acme.com")],
      claimedElsewhere: new Map(),
    });
    expect(matches.get("u1")).toEqual({
      kind: "match",
      candidate: entry("user:default/jane", "jane@acme.com"),
    });
    expect(conflicts.size).toBe(0);
  });

  it("gives no suggestion when two directory entries share the value", () => {
    const { matches } = matchPeople({
      people: [{ userId: "u1", key: "jane@acme.com" }],
      candidates: [
        entry("user:default/jane", "jane@acme.com"),
        entry("user:other/jane", "jane@acme.com"),
      ],
      claimedElsewhere: new Map(),
    });
    expect(matches.get("u1")).toEqual({ kind: "ambiguous" });
  });

  it("treats the same address listed twice as one address", () => {
    const { matches } = matchPeople({
      people: [{ userId: "u1", key: "jane@acme.com" }],
      candidates: [
        entry("user:default/jane", "jane@acme.com"),
        entry("user:default/jane", "jane@acme.com"),
      ],
      claimedElsewhere: new Map(),
    });
    expect(matches.get("u1")?.kind).toBe("match");
  });

  it("reports a conflict when one address is claimed by two people", () => {
    const { matches, conflicts } = matchPeople({
      people: [
        { userId: "u1", key: "shared" },
        { userId: "u2", key: "shared" },
      ],
      candidates: [entry("user:default/ops", "shared")],
      claimedElsewhere: new Map(),
    });
    expect(matches.get("u1")).toEqual({ kind: "conflict", addressKey: "user:default/ops" });
    expect(matches.get("u2")).toEqual({ kind: "conflict", addressKey: "user:default/ops" });
    expect([...(conflicts.get("user:default/ops") ?? [])].toSorted()).toEqual(["u1", "u2"]);
  });

  it("never suggests an address someone else already proved", () => {
    const { matches, conflicts } = matchPeople({
      people: [{ userId: "u2", key: "jane@acme.com" }],
      candidates: [entry("user:default/jane", "jane@acme.com")],
      claimedElsewhere: new Map([["user:default/jane", new Set(["u1"])]]),
    });
    expect(matches.get("u2")?.kind).toBe("conflict");
    expect([...(conflicts.get("user:default/jane") ?? [])].toSorted()).toEqual(["u1", "u2"]);
  });

  it("does not count a person's own proven address as a conflict", () => {
    const { matches, conflicts } = matchPeople({
      people: [{ userId: "u1", key: "jane@acme.com" }],
      candidates: [entry("user:default/jane", "jane@acme.com")],
      claimedElsewhere: new Map([["user:default/jane", new Set(["u1"])]]),
    });
    expect(matches.get("u1")?.kind).toBe("match");
    expect(conflicts.size).toBe(0);
  });

  it("does not match a person without a key", () => {
    const { matches } = matchPeople({
      people: [{ userId: "u1" }],
      candidates: [entry("user:default/jane", "jane@acme.com")],
      claimedElsewhere: new Map(),
    });
    expect(matches.get("u1")).toEqual({ kind: "none" });
  });
});

const row = (overrides: Partial<IdentityRowState> & { userId: string }): IdentityRowState => ({
  status: "active",
  addressKey: "user:default/jane",
  matchedBy: null,
  reason: null,
  ...overrides,
});

describe("reconcileIdentities", () => {
  const janeMatch = new Map([
    ["u1", { kind: "match" as const, candidate: entry("user:default/jane", "jane@acme.com") }],
  ]);

  it("suggests a new match, never activating it", () => {
    expect(
      reconcileIdentities({
        rows: [],
        matches: janeMatch,
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(["user:default/jane"]),
      }),
    ).toEqual([
      {
        op: "suggest",
        userId: "u1",
        candidate: entry("user:default/jane", "jane@acme.com"),
        vouched: false,
        fresh: true,
      },
    ]);
  });

  it("keeps an unchanged suggestion without re-prompting", () => {
    const ops = reconcileIdentities({
      rows: [row({ userId: "u1", status: "suggested" })],
      matches: janeMatch,
      matchedBy: RULE,
      vouch: true,
      directoryKeys: undefined,
    });
    expect(ops).toEqual([
      expect.objectContaining({ op: "suggest", fresh: false, vouched: true }),
    ]);
  });

  it("drops a suggestion that no longer matches", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", status: "suggested" })],
        matches: new Map([["u1", { kind: "none" as const }]]),
        matchedBy: RULE,
        vouch: false,
        directoryKeys: undefined,
      }),
    ).toEqual([{ op: "remove-suggestion", userId: "u1" }]);
  });

  it("keeps 'Not me' for the same address, but suggests a different one", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", status: "declined" })],
        matches: janeMatch,
        matchedBy: RULE,
        vouch: false,
        directoryKeys: undefined,
      }),
    ).toEqual([]);
    const ops = reconcileIdentities({
      rows: [row({ userId: "u1", status: "declined", addressKey: "user:default/old" })],
      matches: janeMatch,
      matchedBy: RULE,
      vouch: false,
      directoryKeys: undefined,
    });
    expect(ops).toEqual([expect.objectContaining({ op: "suggest", fresh: true })]);
  });

  it("pauses an active identity whose match changed", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", addressKey: "user:default/old", matchedBy: RULE })],
        matches: janeMatch,
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(["user:default/old", "user:default/jane"]),
      }),
    ).toEqual([{ op: "pause", userId: "u1", reason: "changed" }]);
  });

  it("does not re-check a manual identity against the match rule", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", addressKey: "user:default/other" })],
        matches: janeMatch,
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(["user:default/other"]),
      }),
    ).toEqual([{ op: "checked", userId: "u1" }]);
  });

  it("pauses an address the full directory no longer has, and resumes it when back", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1" })],
        matches: new Map(),
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(),
      }),
    ).toEqual([{ op: "pause", userId: "u1", reason: "not-found" }]);
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", status: "paused", reason: "not-found" })],
        matches: new Map(),
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(["user:default/jane"]),
      }),
    ).toEqual([{ op: "resume", userId: "u1" }]);
  });

  it("never pauses for a missing address when the listing did not complete", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1" })],
        matches: new Map(),
        matchedBy: RULE,
        vouch: false,
        directoryKeys: undefined,
      }),
    ).toEqual([{ op: "checked", userId: "u1" }]);
  });

  it("pauses as not-found (not changed) when the address left the directory", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", status: "active", matchedBy: RULE })],
        matches: new Map([["u1", { kind: "none" as const }]]),
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set<string>(),
      }),
    ).toEqual([{ op: "pause", userId: "u1", reason: "not-found" }]);
  });

  it("keeps a 'changed' pause until the person acts", () => {
    expect(
      reconcileIdentities({
        rows: [row({ userId: "u1", status: "paused", reason: "changed", matchedBy: RULE })],
        matches: janeMatch,
        matchedBy: RULE,
        vouch: false,
        directoryKeys: new Set(["user:default/jane"]),
      }),
    ).toEqual([]);
  });
});

describe("planLegacyGuess", () => {
  it("keeps the old guess only when the directory confirms it by verified email", () => {
    const match = { kind: "match" as const, candidate: entry("user:default/jane", "jane@acme.com") };
    expect(planLegacyGuess({ guessKey: "user:default/jane", match })).toBe("activate");
    expect(planLegacyGuess({ guessKey: "user:default/j.doe", match })).toBe("suggest");
    expect(planLegacyGuess({ guessKey: "user:default/jane", match: { kind: "none" } })).toBe("suggest");
    expect(planLegacyGuess({ guessKey: undefined, match })).toBe("suggest");
  });
});
