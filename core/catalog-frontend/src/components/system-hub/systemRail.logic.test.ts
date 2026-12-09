import { describe, expect, it } from "bun:test";
import type { SystemContact } from "@checkstack/catalog-common";
import { railContacts } from "./systemRail.logic";

const createdAt = new Date("2026-01-01T00:00:00Z");

describe("railContacts", () => {
  it("puts on-call contacts first and resolves names and addresses", () => {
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
      {
        id: "d",
        systemId: "s",
        type: "mailbox",
        email: "pager@example.com",
        label: "primary oncall",
        createdAt,
      },
    ];
    expect(railContacts(contacts)).toEqual([
      { id: "b", name: "Ada", email: "ada@example.com", label: "On-call", onCall: true },
      {
        id: "d",
        name: "pager@example.com",
        email: "pager@example.com",
        label: "primary oncall",
        onCall: true,
      },
      {
        id: "a",
        name: "team@example.com",
        email: "team@example.com",
        label: "Team inbox",
        onCall: false,
      },
      { id: "c", name: "u2", email: undefined, label: null, onCall: false },
    ]);
  });

  it("does not treat words merely containing 'call' as on-call", () => {
    const contacts: SystemContact[] = [
      {
        id: "x",
        systemId: "s",
        type: "mailbox",
        email: "x@example.com",
        label: "Callback list",
        createdAt,
      },
    ];
    expect(railContacts(contacts)[0].onCall).toBe(false);
  });
});
