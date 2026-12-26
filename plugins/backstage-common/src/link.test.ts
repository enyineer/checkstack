import { describe, expect, it } from "bun:test";

import {
  backstageLinkIgnoreEntrySchema,
  isAnnotationLinkIgnored,
  type BackstageLinkIgnoreEntry,
} from "./index";

const entry: BackstageLinkIgnoreEntry = {
  entityRef: "component:default/payments-api",
  systemId: "sys_payments",
  reason: "wrong system",
  ignoredBy: "user:default/alice",
  ignoredAt: "2026-12-12T00:00:00Z",
};

describe("backstageLinkIgnoreEntrySchema", () => {
  it("accepts a valid entry", () => {
    expect(backstageLinkIgnoreEntrySchema.safeParse(entry).success).toBe(true);
  });

  it("rejects a malformed entity ref or timestamp", () => {
    expect(
      backstageLinkIgnoreEntrySchema.safeParse({ ...entry, entityRef: "nope" }).success,
    ).toBe(false);
    expect(
      backstageLinkIgnoreEntrySchema.safeParse({ ...entry, ignoredAt: "yesterday" }).success,
    ).toBe(false);
  });
});

describe("isAnnotationLinkIgnored", () => {
  it("matches the exact entity-ref/system-id pair", () => {
    expect(
      isAnnotationLinkIgnored({
        ignoreList: [entry],
        entityRef: entry.entityRef,
        systemId: entry.systemId,
      }),
    ).toBe(true);
  });

  it("does not suppress a different system on the same entity", () => {
    expect(
      isAnnotationLinkIgnored({
        ignoreList: [entry],
        entityRef: entry.entityRef,
        systemId: "sys_other",
      }),
    ).toBe(false);
  });

  it("returns false for an empty ignore list", () => {
    expect(
      isAnnotationLinkIgnored({
        ignoreList: [],
        entityRef: entry.entityRef,
        systemId: entry.systemId,
      }),
    ).toBe(false);
  });
});
