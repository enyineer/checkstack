import { describe, expect, test } from "bun:test";
import type { Shift } from "@checkstack/oncall-common";
import {
  colorIndexFor,
  dayMarks,
  describeBar,
  TIMELINE_COLORS,
  timelineBars,
} from "./timeline.logic";

const shift = (userId: string, start: string, end: string): Shift => ({
  user: { userId, name: userId.toUpperCase() },
  start: new Date(start),
  end: new Date(end),
});

const from = new Date("2026-01-05T00:00:00Z");
const to = new Date("2026-01-15T00:00:00Z"); // 10 days

describe("timelineBars", () => {
  test("positions a bar as a percentage of the range", () => {
    const [bar] = timelineBars({
      shifts: [shift("a", "2026-01-07T00:00:00Z", "2026-01-10T00:00:00Z")],
      from,
      to,
    });
    expect(bar!.leftPercent).toBeCloseTo(20);
    expect(bar!.widthPercent).toBeCloseTo(30);
    expect(bar!.name).toBe("A");
  });

  test("clips a shift that starts before or ends after the range", () => {
    const bars = timelineBars({
      shifts: [
        shift("a", "2026-01-01T00:00:00Z", "2026-01-06T00:00:00Z"),
        shift("b", "2026-01-14T00:00:00Z", "2026-01-20T00:00:00Z"),
      ],
      from,
      to,
    });
    expect(bars[0]!.leftPercent).toBe(0);
    expect(bars[0]!.widthPercent).toBeCloseTo(10);
    expect(bars[1]!.leftPercent + bars[1]!.widthPercent).toBeCloseTo(100);
  });

  test("drops shifts outside the range and empty ranges", () => {
    expect(
      timelineBars({
        shifts: [shift("a", "2026-02-01T00:00:00Z", "2026-02-02T00:00:00Z")],
        from,
        to,
      }),
    ).toEqual([]);
    expect(timelineBars({ shifts: [], from: to, to: from })).toEqual([]);
  });

  test("an unnamed external person still gets a label and a stable color", () => {
    const [bar] = timelineBars({
      shifts: [{ user: { userId: null, name: "Gina" }, start: from, end: to }],
      from,
      to,
    });
    expect(bar!.name).toBe("Gina");
    expect(bar!.colorIndex).toBe(colorIndexFor({ userKey: "Gina" }));
  });
});

describe("colorIndexFor", () => {
  test("is stable and inside the palette", () => {
    expect(colorIndexFor({ userKey: "alice" })).toBe(
      colorIndexFor({ userKey: "alice" }),
    );
    for (const id of ["a", "b", "c", "user-1", "user-2", "x".repeat(40)]) {
      const index = colorIndexFor({ userKey: id });
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(TIMELINE_COLORS);
    }
  });
});

describe("dayMarks", () => {
  test("one mark per local midnight, Mondays flagged", () => {
    const marks = dayMarks({ from, to, timeZone: "UTC" });
    expect(marks).toHaveLength(10);
    expect(marks[0]).toMatchObject({
      label: "Mon 5",
      weekStart: true,
      leftPercent: 0,
    });
    expect(marks.filter((m) => m.weekStart).map((m) => m.label)).toEqual([
      "Mon 5",
      "Mon 12",
    ]);
  });

  test("midnights follow the zone", () => {
    const marks = dayMarks({
      from: new Date("2026-01-05T00:00:00Z"),
      to: new Date("2026-01-07T00:00:00Z"),
      timeZone: "Europe/Berlin",
    });
    // Berlin midnight is 23:00Z the day before: Jan 6 at 23:00Z = 1 day - 1h in.
    expect(marks.map((m) => m.label)).toEqual(
      ["Tue 6", "Wed 7"].slice(0, marks.length),
    );
    expect(marks[0]!.leftPercent).toBeCloseTo(
      ((23 * 3_600_000) / (2 * 86_400_000)) * 100,
    );
  });
});

describe("describeBar", () => {
  test("reads out who and when", () => {
    const [bar] = timelineBars({
      shifts: [shift("a", "2026-01-07T09:00:00Z", "2026-01-10T09:00:00Z")],
      from,
      to,
    });
    expect(describeBar({ bar: bar!, timeZone: "UTC" })).toContain(
      "A, Wed, Jan 7",
    );
  });
});
