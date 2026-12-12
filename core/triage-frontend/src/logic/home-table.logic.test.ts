import { describe, expect, it } from "bun:test";
import { makeGroup, makeIssue } from "../testing/fixtures";
import {
  filterGroupsByTone,
  filterNoteText,
  healthyCountText,
  isRowExpanded,
  issueChips,
  ownerCell,
  summaryCounts,
} from "./home-table.logic";

const critical = makeGroup({ systemId: "a", worstSeverity: "critical", status: "down" });
const failing = makeGroup({ systemId: "b", worstSeverity: "error", status: "down" });
const degraded = makeGroup({ systemId: "c", worstSeverity: "warn", status: "degraded" });
const watch = makeGroup({ systemId: "d", worstSeverity: "info", status: null });

describe("summaryCounts", () => {
  it("counts systems in the Critical / Degraded / Watch buckets, worst first", () => {
    expect(
      summaryCounts({ groups: [critical, failing, degraded, watch] }).map(
        ({ tone, count, word }) => ({ tone, count, word }),
      ),
    ).toEqual([
      { tone: "error", count: 2, word: "critical" },
      { tone: "warn", count: 1, word: "degraded" },
      { tone: "info", count: 1, word: "watch" },
    ]);
  });

  it("counts a major incident (severity error, status degraded) as degraded", () => {
    const major = makeGroup({ systemId: "e", worstSeverity: "error", status: "degraded" });
    expect(
      summaryCounts({ groups: [major] }).map(({ tone, count }) => ({ tone, count })),
    ).toEqual([
      { tone: "error", count: 0 },
      { tone: "warn", count: 1 },
      { tone: "info", count: 0 },
    ]);
  });

  it("keeps empty buckets so the strip always reads the same", () => {
    const counts = summaryCounts({ groups: [critical] });
    expect(counts.map((c) => c.count)).toEqual([1, 0, 0]);
    expect(counts[0].filterLabel).toBe("Show only critical systems");
    expect(counts[2].status).toBe("neutral");
  });

  it("names the healthy count only when it is known", () => {
    expect(healthyCountText({ count: 18 })).toBe("18 up");
    expect(healthyCountText({ count: 0 })).toBe("0 up");
    expect(healthyCountText({ count: null })).toBeNull();
  });
});

describe("filterGroupsByTone", () => {
  const groups = [critical, failing, degraded, watch];

  it("keeps every row without a filter", () => {
    expect(filterGroupsByTone({ groups, tone: null })).toEqual(groups);
  });

  it("keeps only the rows of the chosen bucket, in order", () => {
    expect(
      filterGroupsByTone({ groups, tone: "error" }).map((g) => g.systemId),
    ).toEqual(["a", "b"]);
    expect(
      filterGroupsByTone({ groups, tone: "info" }).map((g) => g.systemId),
    ).toEqual(["d"]);
  });

  it("describes what a filter hides", () => {
    expect(filterNoteText({ tone: "error", shown: 2, total: 4 })).toBe(
      "Showing 2 critical systems of 4.",
    );
    expect(filterNoteText({ tone: "warn", shown: 1, total: 4 })).toBe(
      "Showing 1 degraded system of 4.",
    );
    expect(filterNoteText({ tone: "info", shown: 0, total: 4 })).toBe(
      "No watch systems right now.",
    );
  });
});

describe("issueChips", () => {
  it("shows every issue when three or fewer", () => {
    const group = makeGroup({
      issues: [
        makeIssue({ id: "1", title: "HTTP check" }),
        makeIssue({ id: "2", title: "Checkout down", reference: "INC-208" }),
      ],
    });
    expect(issueChips({ group })).toEqual({
      chips: [
        { id: "1", label: "HTTP check" },
        { id: "2", label: "INC-208 Checkout down" },
      ],
      moreCount: 0,
      downstreamLabel: null,
    });
  });

  it("folds issues beyond three into +N", () => {
    const group = makeGroup({
      issues: ["1", "2", "3", "4", "5"].map((id) =>
        makeIssue({ id, title: `Issue ${id}` }),
      ),
    });
    const summary = issueChips({ group });
    expect(summary.chips.map((c) => c.id)).toEqual(["1", "2", "3"]);
    expect(summary.moreCount).toBe(2);
  });

  it("adds a downstream chip when other systems fold under this one", () => {
    const group = makeGroup({ downstreamSystemIds: ["x", "y"] });
    expect(issueChips({ group }).downstreamLabel).toBe("+2 downstream");
  });
});

describe("isRowExpanded", () => {
  it("starts rows expanded when there are one or two systems", () => {
    expect(isRowExpanded({ systemId: "a", toggled: {}, groupCount: 1 })).toBe(true);
    expect(isRowExpanded({ systemId: "a", toggled: {}, groupCount: 2 })).toBe(true);
  });

  it("starts rows collapsed from three systems on", () => {
    expect(isRowExpanded({ systemId: "a", toggled: {}, groupCount: 3 })).toBe(false);
  });

  it("follows the user's own toggle over the default", () => {
    expect(
      isRowExpanded({ systemId: "a", toggled: { a: false }, groupCount: 1 }),
    ).toBe(false);
    expect(
      isRowExpanded({ systemId: "a", toggled: { a: true }, groupCount: 9 }),
    ).toBe(true);
  });
});

describe("ownerCell", () => {
  it("names the owning team and who acknowledged", () => {
    expect(
      ownerCell({
        group: makeGroup({
          acknowledgement: {
            byUserId: "u1",
            byName: "Nico",
            at: new Date().toISOString(),
            note: null,
          },
        }),
      }),
    ).toEqual({ owner: "Payments", acknowledged: "Acked by Nico" });
  });

  it("is empty without an owner or acknowledgement", () => {
    expect(
      ownerCell({ group: makeGroup({ ownerTeam: null, acknowledgement: null }) }),
    ).toEqual({ owner: null, acknowledged: null });
  });
});
