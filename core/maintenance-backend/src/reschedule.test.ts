import { describe, expect, it } from "bun:test";
import type { MaintenanceStatus } from "@checkstack/maintenance-common";
import {
  automaticTransitionTime,
  isPutBackToScheduled,
  statusFromTimeline,
} from "./reschedule";

const at = (hour: number) => new Date(Date.UTC(2026, 5, 1, hour));
const now = at(12);

const ask = (
  status: MaintenanceStatus,
  previous: [number, number],
  next: [number, number],
) =>
  isPutBackToScheduled({
    status,
    previous: { startAt: at(previous[0]), endAt: at(previous[1]) },
    next: { startAt: at(next[0]), endAt: at(next[1]) },
    now,
  });

describe("isPutBackToScheduled", () => {
  const cases: [string, Parameters<typeof ask>, boolean][] = [
    ["a running window moved to a later start", ["in_progress", [11, 14], [15, 18]], true],
    ["a running window that ends later", ["in_progress", [11, 14], [11, 18]], false],
    ["a running window with a corrected past start", ["in_progress", [11, 14], [10, 14]], false],
    ["a window started early, saved with the same times", ["in_progress", [13, 14], [13, 14]], false],
    ["a completed window that ends later", ["completed", [9, 11], [9, 14]], true],
    ["a completed window moved to the future", ["completed", [9, 11], [15, 18]], true],
    ["a completed window whose times stay in the past", ["completed", [8, 10], [9, 11]], false],
    ["a window closed early, saved with the same times", ["completed", [11, 14], [11, 14]], false],
    ["a window closed early, with a corrected past start", ["completed", [11, 14], [10, 14]], false],
    ["a scheduled window", ["scheduled", [13, 14], [15, 18]], false],
    ["a canceled window", ["cancelled", [11, 14], [15, 18]], false],
  ];
  for (const [name, args, expected] of cases) {
    it(`${name}: ${expected ? "yes" : "no"}`, () => {
      expect(ask(...args)).toBe(expected);
    });
  }
});

describe("automaticTransitionTime", () => {
  const justAfter = (hour: number) => new Date(at(hour).getTime() + 1);
  const cases: [string, Parameters<typeof automaticTransitionTime>[0], Date][] = [
    ["the planned time", { plannedAt: at(9), rescheduledAt: null, latestStatusEntryAt: undefined }, at(9)],
    ["the planned time after older entries", { plannedAt: at(9), rescheduledAt: at(7), latestStatusEntryAt: at(8) }, at(9)],
    ["after the reopening", { plannedAt: at(9), rescheduledAt: at(11), latestStatusEntryAt: at(10) }, justAfter(11)],
    ["after a later status entry", { plannedAt: at(9), rescheduledAt: null, latestStatusEntryAt: at(10) }, justAfter(10)],
  ];
  for (const [name, args, expected] of cases) {
    it(name, () => {
      expect(automaticTransitionTime(args)).toEqual(expected);
    });
  }
});

describe("statusFromTimeline", () => {
  const entry = (
    statusChange: MaintenanceStatus,
    shown: number,
    recorded = shown,
  ) => ({
    id: `${statusChange}-${shown}`,
    statusChange,
    createdAt: at(shown),
    editHistory:
      recorded === shown ? [] : [{ createdAt: at(recorded).toISOString() }],
  });
  const cases: [string, ReturnType<typeof entry>[], number | null, MaintenanceStatus | undefined][] = [
    ["no entry", [], null, undefined],
    ["the latest entry", [entry("completed", 3), entry("in_progress", 1)], null, "completed"],
    ["the corrected time decides", [entry("completed", 1, 4), entry("in_progress", 2)], null, "in_progress"],
    ["only entries of the old schedule", [entry("in_progress", 1)], 5, "scheduled"],
    ["an old entry with a corrected time", [entry("in_progress", 2, 1)], 5, "scheduled"],
    ["an old entry moved after the reschedule", [entry("in_progress", 6, 1)], 5, "in_progress"],
    ["a later start corrected to before", [entry("scheduled", 5), entry("in_progress", 4, 6)], 5, "in_progress"],
    ["a later end after a corrected start", [entry("in_progress", 4, 6), entry("completed", 7)], 5, "completed"],
    ["the reschedule entry dated back", [entry("in_progress", 1), entry("scheduled", 0, 5)], 5, "scheduled"],
  ];
  for (const [name, entries, rescheduled, expected] of cases) {
    it(`${name}: ${expected}`, () => {
      expect(
        statusFromTimeline({
          entries,
          rescheduledAt: rescheduled === null ? null : at(rescheduled),
        }),
      ).toBe(expected);
    });
  }
});
