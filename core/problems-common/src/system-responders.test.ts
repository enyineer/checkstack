import { describe, expect, it } from "bun:test";
import {
  summarizeSystemResponders,
  type ResponderRow,
} from "./system-responders";

const row = (over: Partial<ResponderRow>): ResponderRow => ({
  systemId: "s1",
  responderUserId: "u1",
  severity: "warning",
  openedAt: new Date("2026-01-01T00:00:00Z"),
  id: "p1",
  ...over,
});

describe("summarizeSystemResponders", () => {
  it("names the responder of the most severe problem, not the oldest", () => {
    const out = summarizeSystemResponders({
      rows: [
        row({ id: "p1", responderUserId: "old" }),
        row({
          id: "p2",
          responderUserId: "crit",
          severity: "critical",
          openedAt: new Date("2026-02-01T00:00:00Z"),
        }),
      ],
    });
    expect(out.get("s1")).toEqual({ userId: "crit", others: 1 });
  });
  it("breaks a severity tie by the longest-open problem", () => {
    const out = summarizeSystemResponders({
      rows: [
        row({
          id: "p2",
          responderUserId: "new",
          openedAt: new Date("2026-03-01T00:00:00Z"),
        }),
        row({ id: "p1", responderUserId: "old" }),
      ],
    });
    expect(out.get("s1")?.userId).toBe("old");
  });
  it("counts distinct other people once, and zero for a single person", () => {
    const out = summarizeSystemResponders({
      rows: [
        row({ id: "p1", responderUserId: "a", severity: "error" }),
        row({ id: "p2", responderUserId: "a" }),
        row({ id: "p3", responderUserId: "b" }),
        row({ id: "p4", responderUserId: "b" }),
        row({ id: "q1", systemId: "s2", responderUserId: "z" }),
      ],
    });
    expect(out.get("s1")).toEqual({ userId: "a", others: 1 });
    expect(out.get("s2")).toEqual({ userId: "z", others: 0 });
  });
  it("returns nothing for no rows", () => {
    expect(summarizeSystemResponders({ rows: [] }).size).toBe(0);
  });
});
