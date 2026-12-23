import { describe, expect, it } from "bun:test";
import {
  changedKindOf,
  changedSummary,
  changedWindow,
  groupChanged,
  type ChangedProblem,
} from "./changed.logic";

const now = new Date("2026-06-01T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const since = ago(180);

let seq = 0;
const problem = (over: Partial<ChangedProblem> = {}): ChangedProblem => ({
  id: `p${++seq}`,
  title: "Latency above normal",
  severity: "error",
  state: "open",
  openedAt: ago(30),
  closedAt: null,
  href: "/problems/p",
  systemId: null,
  ...over,
});

describe("changedWindow", () => {
  it("starts at the previous visit and says how long ago", () => {
    const window = changedWindow({ previousVisitAt: ago(180).toISOString(), now });
    expect(window.since.getTime()).toBe(ago(180).getTime());
    expect(window.label).toBe("since your last visit 3 h ago");
  });

  it("caps to 24h when the last visit is older", () => {
    const window = changedWindow({ previousVisitAt: ago(60 * 48).toISOString(), now });
    expect(window.since.getTime()).toBe(ago(60 * 24).getTime());
    expect(window.label).toBe("in the last 24 h");
  });

  it("uses 24h on a first visit, an unparsable time or a future time", () => {
    for (const previousVisitAt of [null, "garbage", new Date(now.getTime() + 60_000).toISOString()]) {
      expect(changedWindow({ previousVisitAt, now }).label).toBe("in the last 24 h");
    }
  });
});

describe("changedKindOf", () => {
  it("recovered wins over new for a problem that opened and closed in the window", () => {
    expect(changedKindOf({ problem: { openedAt: ago(60), closedAt: ago(10) }, since })).toBe("recovered");
  });
  it("new when it opened in the window and is still going", () => {
    expect(changedKindOf({ problem: { openedAt: ago(60), closedAt: null }, since })).toBe("new");
  });
  it("escalated when it was open before the window", () => {
    expect(changedKindOf({ problem: { openedAt: ago(600), closedAt: null }, since })).toBe("escalated");
  });
  it("a problem closed before the window is not recovered in it", () => {
    expect(changedKindOf({ problem: { openedAt: ago(600), closedAt: ago(400) }, since })).toBe("escalated");
  });
});

describe("groupChanged", () => {
  it("groups in New, Recovered, Escalated order and drops empty groups", () => {
    const groups = groupChanged({
      problems: [
        problem({ openedAt: ago(600) }),
        problem({ openedAt: ago(20) }),
        problem({ openedAt: ago(90), closedAt: ago(5), state: "closed" }),
      ],
      since,
    });
    expect(groups.map((g) => [g.kind, g.count])).toEqual([
      ["new", 1],
      ["recovered", 1],
      ["escalated", 1],
    ]);
    expect(groupChanged({ problems: [], since })).toEqual([]);
  });

  it("limits items to 5 but keeps the full count, most severe first", () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      problem({
        id: `n${index}`,
        severity: index === 6 ? "critical" : "warning",
        openedAt: ago(10 + index),
      }),
    );
    const [group] = groupChanged({ problems: many, since });
    expect(group.count).toBe(7);
    expect(group.items).toHaveLength(5);
    expect(group.items[0].id).toBe("n6");
    expect(group.items[1].id).toBe("n0");
  });
});

describe("changedSummary", () => {
  it("joins counts for the collapsed row", () => {
    expect(
      changedSummary({
        groups: [
          { kind: "new", count: 2 },
          { kind: "recovered", count: 1 },
        ],
      }),
    ).toBe("2 new · 1 recovered");
    expect(changedSummary({ groups: [] })).toBe("");
  });
});
