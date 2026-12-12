/**
 * Guard: Home and its dashboard surfaces word the things they count and list
 * with ONE word - the Problems glossary ("problems"), never "issues".
 *
 * Home's queue, its summary line and sidebar badge, the wall and the
 * dashboard's "System health" widget all count or list the same problems as the
 * Problems pages, so a reader who opens Problems after Home must not meet a
 * second name for the same thing. The old wording said "issues" ("6 issues on 3
 * systems", an "Issues" column, "Critical issues active"); this pins the
 * wording every pure helper and the tour contribute.
 */
import { describe, expect, it } from "bun:test";
import { buildSystemHealthFrame } from "../core/dashboards-backend/src/core-widget-readers";
import {
  ALL_UP,
  fleetHealthCaption,
} from "../core/dashboard-frontend/src/logic/fleetHealth.logic";
import {
  healthyText,
  summaryText,
} from "../core/triage-frontend/src/logic/group.logic";
import { makeGroup } from "../core/triage-frontend/src/testing/fixtures";
import { triageTourContribution } from "../core/triage-common/src/tour";

const ISSUE_WORD = /\bissues?\b/i;

/** Every user-facing line of the triage tour (titles, promises, steps). */
function tourLines(): string[] {
  const lines: string[] = [];
  for (const chapter of triageTourContribution.chapters) {
    lines.push(String(chapter.title), String(chapter.promise));
    for (const level of chapter.levels) {
      lines.push(String(level.promise));
      for (const step of level.steps) {
        lines.push(String(step.title), String(step.text));
      }
    }
  }
  return lines;
}

describe("Home words the things it counts as 'problems', never 'issues'", () => {
  it("never says 'issues' in the summary line, the up count or the health captions", () => {
    const lines = [
      summaryText({ groups: [makeGroup()] }),
      summaryText({ groups: [] }),
      healthyText({ count: 3, scope: "all" }) ?? "",
      ALL_UP,
      fleetHealthCaption({
        problemsCount: 2,
        counts: { error: 2, warn: 0, info: 0 },
      }).caption,
      fleetHealthCaption({
        problemsCount: 1,
        counts: { error: 0, warn: 1, info: 0 },
      }).caption,
      fleetHealthCaption({
        problemsCount: 1,
        counts: { error: 0, warn: 0, info: 1 },
      }).caption,
    ];
    expect(lines.filter((line) => ISSUE_WORD.test(line))).toEqual([]);
  });

  it("labels the system-health table's count column with the Problems glossary", () => {
    const { frame } = buildSystemHealthFrame({
      groups: [makeGroup()],
      systemCount: 1,
    });
    if (frame.kind !== "table") throw new Error("expected a table frame");
    const labels = frame.columns.map((column) => column.label);
    expect(labels).toEqual(["System", "Status", "Problems"]);
    expect(labels.filter((label) => ISSUE_WORD.test(label))).toEqual([]);
  });

  it("never says 'issues' in the Home tour", () => {
    expect(tourLines().filter((line) => ISSUE_WORD.test(line))).toEqual([]);
  });
});
