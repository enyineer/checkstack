import { describe, expect, it } from "bun:test";
import type { SystemContact } from "@checkstack/catalog-common";
import { ownerLineState, railContacts } from "./systemRail.logic";

const createdAt = new Date("2026-01-01T00:00:00Z");

describe("railContacts", () => {
  it("resolves names and addresses and keeps the stored order", () => {
    const contacts: SystemContact[] = [
      {
        id: "a",
        systemId: "s",
        type: "mailbox",
        email: "team@example.com",
        label: "Team inbox",
        createdAt,
      },
      {
        id: "b",
        systemId: "s",
        type: "user",
        userId: "u1",
        userName: "Ada",
        userEmail: "ada@example.com",
        label: "On-call",
        createdAt,
      },
      {
        id: "c",
        systemId: "s",
        type: "user",
        userId: "u2",
        label: null,
        createdAt,
      },
    ];
    expect(railContacts(contacts)).toEqual([
      { id: "a", name: "team@example.com", email: "team@example.com", label: "Team inbox" },
      { id: "b", name: "Ada", email: "ada@example.com", label: "On-call" },
      { id: "c", name: "u2", email: undefined, label: null },
    ]);
  });

  it("a contact labelled on-call is not treated specially (schedules decide who is on call)", () => {
    const contacts: SystemContact[] = [
      { id: "x", systemId: "s", type: "mailbox", email: "x@example.com", label: "Callback list", createdAt },
      { id: "y", systemId: "s", type: "mailbox", email: "y@example.com", label: "On-call", createdAt },
    ];
    expect(railContacts(contacts).map((c) => c.id)).toEqual(["x", "y"]);
  });
});

describe("ownerLineState", () => {
  const base = { canReadTeams: true, loading: false, hasOwnership: true, hasOwnerPhrase: true };
  it("a denied team read never claims there is no owner", () => {
    expect(ownerLineState({ ...base, canReadTeams: false, hasOwnership: false, hasOwnerPhrase: false })).toBe("hidden");
  });
  it("loading and failed reads make no claim", () => {
    expect(ownerLineState({ ...base, loading: true, hasOwnership: false, hasOwnerPhrase: false })).toBe("loading");
    expect(ownerLineState({ ...base, hasOwnership: false, hasOwnerPhrase: false })).toBe("unavailable");
  });
  it("only a successful empty read says nobody owns it", () => {
    expect(ownerLineState({ ...base, hasOwnerPhrase: false })).toBe("unowned");
    expect(ownerLineState(base)).toBe("owned");
  });
});
