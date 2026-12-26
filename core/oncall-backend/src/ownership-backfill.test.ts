import { describe, expect, test } from "bun:test";
import {
  migratedId,
  migratedObjects,
  planOwnerWrites,
} from "./ownership-backfill";

describe("migratedId matches the migration SQL's md5 uuid", () => {
  test("is a uuid-shaped string, stable per kind and system", () => {
    const a = migratedId({ kind: "schedule", systemId: "sys-1" });
    expect(a).toMatch(
      /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/,
    );
    expect(a).toBe(migratedId({ kind: "schedule", systemId: "sys-1" }));
    expect(a).not.toBe(migratedId({ kind: "policy", systemId: "sys-1" }));
    // md5('oncall-migration:schedule:sys-1') computed independently
    expect(a).toBe(
      (() => {
        const h = new Bun.CryptoHasher("md5")
          .update("oncall-migration:schedule:sys-1")
          .digest("hex");
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
      })(),
    );
  });
});

describe("migratedObjects", () => {
  test("finds the migrated schedule and policy of a system attachment only", () => {
    const sched = migratedId({ kind: "schedule", systemId: "s1" });
    const pol = migratedId({ kind: "policy", systemId: "s1" });
    const items = migratedObjects({
      attachments: [
        {
          targetKind: "system",
          targetId: "s1",
          scheduleId: sched,
          policyId: pol,
        },
        // A user-made schedule on another system is not migrated.
        {
          targetKind: "system",
          targetId: "s2",
          scheduleId: "mine",
          policyId: null,
        },
        // A group attachment never is.
        {
          targetKind: "group",
          targetId: "s1",
          scheduleId: sched,
          policyId: pol,
        },
      ],
    });
    expect(items).toEqual([
      { objectKind: "schedule", objectId: sched, systemId: "s1" },
      { objectKind: "policy", objectId: pol, systemId: "s1" },
    ]);
  });
});

describe("planOwnerWrites is idempotent", () => {
  const items = [
    { objectKind: "schedule" as const, objectId: "a", systemId: "s1" },
    { objectKind: "policy" as const, objectId: "b", systemId: "s1" },
    { objectKind: "schedule" as const, objectId: "c", systemId: "s2" },
  ];
  test("writes the owner team of each unowned object", () => {
    expect(
      planOwnerWrites({
        items,
        ownedObjectIds: new Set(),
        systemOwnerTeam: new Map([
          ["s1", "t1"],
          ["s2", "t2"],
        ]),
      }),
    ).toEqual([
      { ...items[0], teamId: "t1" },
      { ...items[1], teamId: "t1" },
      { ...items[2], teamId: "t2" },
    ]);
  });
  test("already owned objects are left alone (second run writes nothing)", () => {
    expect(
      planOwnerWrites({
        items,
        ownedObjectIds: new Set(["a", "b", "c"]),
        systemOwnerTeam: new Map([
          ["s1", "t1"],
          ["s2", "t2"],
        ]),
      }),
    ).toEqual([]);
  });
  test("a system without an owner team gets nothing", () => {
    expect(
      planOwnerWrites({
        items,
        ownedObjectIds: new Set(),
        systemOwnerTeam: new Map(),
      }),
    ).toEqual([]);
  });
});
