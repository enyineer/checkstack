import { describe, expect, it } from "bun:test";
import type { TriageGroup } from "@checkstack/triage-common";
import {
  FIXTURE_NOW,
  makeAcknowledgement,
  makeGroup,
  makeIssue,
} from "../testing/fixtures";
import { buildAttentionRows } from "./attention-rows.logic";
import {
  filterNoteText,
  freezeRowDefault,
  handlingText,
  isRowExpanded,
  issueChips,
  summaryCounts,
} from "./home-table.logic";

const critical = makeGroup({ systemId: "a", worstSeverity: "critical", status: "down" });
const failing = makeGroup({ systemId: "b", worstSeverity: "error", status: "down" });
const degraded = makeGroup({ systemId: "c", worstSeverity: "warn", status: "degraded" });
const watch = makeGroup({ systemId: "d", worstSeverity: "info", status: null });

const rowsOf = (groups: TriageGroup[]) =>
  buildAttentionRows({ data: { groups, spanningIssues: [] } }).open;

describe("summaryCounts", () => {
  it("counts the rows by bucket, worst first, and leaves empty buckets out", () => {
    expect(
      summaryCounts({ rows: rowsOf([critical, failing, degraded, watch]) }).map(
        ({ tone, count, word }) => ({ tone, count, word }),
      ),
    ).toEqual([
      { tone: "error", count: 2, word: "Down" },
      { tone: "warn", count: 1, word: "Degraded" },
      { tone: "info", count: 1, word: "Watch" },
    ]);
    const only = summaryCounts({ rows: rowsOf([critical]) });
    expect(only.map((count) => count.filterLabel)).toEqual(["Show only down"]);
  });
});

describe("filterNoteText", () => {
  it("describes what a filter hides", () => {
    expect(filterNoteText({ tone: "error", shown: 2, total: 4 })).toBe("Showing 2 of 4: only down");
    expect(filterNoteText({ tone: "warn", shown: 0, total: 4 })).toBe("Nothing is degraded right now.");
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

  it("never shows two chips with the same text", () => {
    const group = makeGroup({
      issues: [
        makeIssue({ id: "1", title: "Missed its target" }),
        makeIssue({ id: "2", title: "Missed its target" }),
        makeIssue({ id: "3", title: "HTTP check" }),
      ],
    });
    const labels = issueChips({ group }).chips.map((chip) => chip.label);
    expect(labels).toEqual(["Missed its target (2 problems)", "HTTP check"]);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("shows only the number of an incident that has a row of its own", () => {
    const group = makeGroup({
      issues: [
        makeIssue({ id: "1", title: "Checkout is failing", reference: "INC-2", spanningId: "incident:inc-2" }),
        makeIssue({ id: "2" }),
      ],
    });
    expect(issueChips({ group }).chips.map((chip) => chip.label)).toEqual(["INC-2", "HTTP check"]);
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
    const group = makeGroup({ downstream: [{ systemId: "x", status: "down", since: null }, { systemId: "y", status: "down", since: null }] });
    expect(issueChips({ group }).downstreamLabel).toBe("+2 downstream");
  });
});

describe("isRowExpanded", () => {
  it("starts rows expanded when there are one or two rows", () => {
    expect(isRowExpanded({ rowId: "a", toggled: {}, rowCount: 1 })).toBe(true);
    expect(isRowExpanded({ rowId: "a", toggled: {}, rowCount: 2 })).toBe(true);
  });

  it("starts rows collapsed from three rows on", () => {
    expect(isRowExpanded({ rowId: "a", toggled: {}, rowCount: 3 })).toBe(false);
  });

  it("follows the user's own toggle over the default", () => {
    expect(
      isRowExpanded({ rowId: "a", toggled: { a: false }, rowCount: 1 }),
    ).toBe(false);
    expect(
      isRowExpanded({ rowId: "a", toggled: { a: true }, rowCount: 9 }),
    ).toBe(true);
  });
});

describe("handlingText", () => {
  const acknowledgement = makeAcknowledgement();
  const now = FIXTURE_NOW;

  it("says who has it and since when, in one line", () => {
    expect(handlingText({ acknowledgement, now })).toBe("Alex Rivera is handling it, 44 min");
    expect(
      handlingText({ acknowledgement: makeAcknowledgement({ at: now.toISOString() }), now }),
    ).toBe("Alex Rivera is handling it");
  });

  it("does not name the same person twice, and counts others", () => {
    expect(
      handlingText({ acknowledgement, responder: { userId: "u1", name: "Alex Rivera" }, now }),
    ).toBe("Alex Rivera is handling it, 44 min");
    expect(
      handlingText({ acknowledgement, responder: { userId: "u2", name: "Ada", others: 1 }, now }),
    ).toBe("Alex Rivera and 2 others are handling it, 44 min");
  });

  it("tells somebody on one problem from somebody who took the system", () => {
    expect(
      handlingText({ acknowledgement: null, responder: { userId: "u2", name: "Ada" }, now }),
    ).toBe("Ada is working on a problem here");
    expect(handlingText({ acknowledgement: null, responder: null, now })).toBeNull();
  });
});

describe("frozen row defaults", () => {
  it("freezes a row's default at first sight and never changes it", () => {
    let defaults = freezeRowDefault({ defaults: {}, rowId: "a", rowCount: 2 });
    expect(defaults).toEqual({ a: true });
    // A refetch now lists 5 groups: "a" keeps its default, a new row gets its own.
    defaults = freezeRowDefault({ defaults, rowId: "a", rowCount: 5 });
    defaults = freezeRowDefault({ defaults, rowId: "b", rowCount: 5 });
    expect(defaults).toEqual({ a: true, b: false });
  });

  it("returns the same object when the row is already frozen", () => {
    const defaults = { a: true };
    expect(freezeRowDefault({ defaults, rowId: "a", rowCount: 9 })).toBe(defaults);
  });

  it("an untouched row does not flip when the group count crosses the limit", () => {
    const defaults = freezeRowDefault({ defaults: {}, rowId: "a", rowCount: 2 });
    expect(isRowExpanded({ rowId: "a", toggled: {}, defaults, rowCount: 3 })).toBe(true);
    const closed = freezeRowDefault({ defaults: {}, rowId: "z", rowCount: 3 });
    expect(isRowExpanded({ rowId: "z", toggled: {}, defaults: closed, rowCount: 1 })).toBe(false);
  });

  it("a user toggle still beats a frozen default", () => {
    expect(isRowExpanded({ rowId: "a", toggled: { a: false }, defaults: { a: true }, rowCount: 1 })).toBe(false);
  });
});
