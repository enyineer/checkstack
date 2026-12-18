import { describe, expect, test } from "bun:test";
import type { OnCallResult, Shift } from "@checkstack/oncall-common";
import {
  chunkContaining,
  joinNames,
  summarizeOnCall,
} from "./onCallView.logic";

const shift = (
  userId: string | null,
  name: string | null,
  start = "2026-01-01T00:00:00Z",
): Shift => ({
  user: { userId, name },
  start: new Date(start),
  end: new Date("2026-01-08T00:00:00Z"),
});

const result = (over: Partial<OnCallResult>): OnCallResult => ({
  attached: true,
  source: { kind: "system", id: "s", name: "checkout" },
  schedule: { id: "sch", name: "Platform" },
  policy: null,
  at: new Date("2026-01-01T00:00:00Z"),
  current: [shift("a", "Alice")],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
  ...over,
});

describe("joinNames", () => {
  test("reads like a sentence and drops repeats", () => {
    expect(joinNames({ shifts: [shift("a", "Alice")] })).toBe("Alice");
    expect(
      joinNames({ shifts: [shift("a", "Alice"), shift("b", "Bob")] }),
    ).toBe("Alice and Bob");
    expect(
      joinNames({
        shifts: [shift("a", "Alice"), shift("b", "Bob"), shift("c", "Cy")],
      }),
    ).toBe("Alice, Bob and Cy");
    expect(
      joinNames({ shifts: [shift("a", "Alice"), shift("a", "Alice")] }),
    ).toBe("Alice");
    expect(joinNames({ shifts: [shift(null, null)] })).toBe("someone");
  });
});

describe("summarizeOnCall", () => {
  test("an unattached target says so, with no names", () => {
    const summary = summarizeOnCall({
      result: result({
        attached: false,
        source: null,
        schedule: null,
        current: [],
      }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("unattached");
    expect(summary.next).toBeNull();
  });

  test("names who is on call now and the next handoff", () => {
    const summary = summarizeOnCall({
      result: result({ next: [shift("b", "Bob", "2026-01-08T09:00:00Z")] }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("on-call");
    expect(summary.headline).toBe("Alice");
    expect(summary.next).toEqual({
      names: "Bob",
      start: new Date("2026-01-08T09:00:00Z"),
    });
    expect(summary.inheritedFrom).toBeNull();
  });

  test("a gap is not reported as nobody being configured", () => {
    const summary = summarizeOnCall({
      result: result({ current: [] }),
      targetKind: "system",
    });
    expect(summary.tone).toBe("gap");
    expect(summary.headline).toContain("gap");
  });

  test("an answer from a group is marked as inherited", () => {
    const summary = summarizeOnCall({
      result: result({ source: { kind: "group", id: "g", name: "Payments" } }),
      targetKind: "system",
    });
    expect(summary.inheritedFrom).toBe("Inherited from the group Payments");
  });

  test("escalation levels after the first become follow-ups", () => {
    const summary = summarizeOnCall({
      result: result({
        escalation: [
          {
            position: 0,
            timeoutMinutes: 15,
            callFlowId: null,
            users: [{ userId: "a", name: "Alice" }],
          },
          {
            position: 1,
            timeoutMinutes: 30,
            callFlowId: null,
            users: [
              { userId: "c", name: "Carol" },
              { userId: null, name: "Gina" },
            ],
          },
        ],
      }),
      targetKind: "team",
    });
    expect(summary.followUps).toEqual(["Then after 15 min: Carol, Gina"]);
  });
});

describe("chunkContaining", () => {
  const ids = Array.from({ length: 450 }, (_, i) => `g${i}`);
  test("rows of the first 200 share the first chunk", () => {
    expect(chunkContaining({ ids, id: "g0", size: 200 })).toHaveLength(200);
    expect(chunkContaining({ ids, id: "g199", size: 200 })[0]).toBe("g0");
  });
  test("a row past the cap gets the chunk it is in, never none", () => {
    const chunk = chunkContaining({ ids, id: "g205", size: 200 });
    expect(chunk[0]).toBe("g200");
    expect(chunk).toContain("g205");
    expect(chunkContaining({ ids, id: "g449", size: 200 })).toHaveLength(50);
  });
  test("every id of the table is covered by exactly one chunk request", () => {
    const covered = new Set(
      ids.flatMap((id) => chunkContaining({ ids, id, size: 200 })),
    );
    expect(covered.size).toBe(450);
  });
  test("an id outside the list is asked for alone", () => {
    expect(chunkContaining({ ids, id: "nope", size: 200 })).toEqual(["nope"]);
  });
});
