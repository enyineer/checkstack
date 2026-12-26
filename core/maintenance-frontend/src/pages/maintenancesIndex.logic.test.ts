import { afterEach, describe, expect, it } from "bun:test";
import { formatClockTime, setTimeZonePreference } from "@checkstack/ui";
import {
  byNextUp,
  filterBySystem,
  formatWindowRange,
} from "./maintenancesIndex.logic";

describe("filterBySystem", () => {
  const items = [
    { id: "1", systemIds: ["a"] },
    { id: "2", systemIds: ["b"] },
  ];
  it("keeps all without a system", () => {
    expect(filterBySystem({ items, systemId: undefined })).toHaveLength(2);
  });
  it("keeps only windows on the system", () => {
    expect(filterBySystem({ items, systemId: "b" }).map((i) => i.id)).toEqual([
      "2",
    ]);
  });
});

describe("formatWindowRange", () => {
  it("omits the end date on the same day", () => {
    expect(
      formatWindowRange({
        startAt: new Date(2026, 4, 3, 14, 0),
        endAt: new Date(2026, 4, 3, 16, 30),
      }),
    ).toBe(`May 3, ${formatClockTime({ value: new Date(2026, 4, 3, 14, 0) })} to ${formatClockTime({ value: new Date(2026, 4, 3, 16, 30) })}`);
  });
  it("shows both dates across midnight", () => {
    expect(
      formatWindowRange({
        startAt: new Date(2026, 4, 3, 22, 0),
        endAt: new Date(2026, 4, 4, 2, 0),
      }),
    ).toBe(`May 3, ${formatClockTime({ value: new Date(2026, 4, 3, 22, 0) })} to May 4, ${formatClockTime({ value: new Date(2026, 4, 4, 2, 0) })}`);
  });
});

describe("formatWindowRange display time zone", () => {
  afterEach(() => setTimeZonePreference({ preference: "local" }));

  it("splits the window on the display zone's day, not the browser's", () => {
    // 22:00-23:30 UTC on 3 May is one day in UTC but 10:00-11:30 on 4 May in Auckland.
    const window = {
      startAt: new Date("2026-05-03T22:00:00Z"),
      endAt: new Date("2026-05-03T23:30:00Z"),
    };
    setTimeZonePreference({ preference: "UTC" });
    expect(formatWindowRange(window)).toStartWith("May 3,");
    setTimeZonePreference({ preference: "Pacific/Auckland" });
    const auckland = formatWindowRange(window);
    expect(auckland).toStartWith("May 4,");
    expect(auckland).not.toContain("May 3");
  });
});

describe("byNextUp", () => {
  const window = (
    id: string,
    status: "scheduled" | "in_progress" | "completed" | "cancelled",
    startDay: number,
    endDay: number,
  ) => ({
    id,
    status,
    startAt: new Date(Date.UTC(2026, 0, startDay)),
    endAt: new Date(Date.UTC(2026, 0, endDay)),
  });

  it("lists what runs, then what starts next, then what ended last", () => {
    const items = [
      window("done-old", "completed", 1, 2),
      window("later", "scheduled", 20, 21),
      window("cancelled-newer", "cancelled", 3, 4),
      window("next", "scheduled", 11, 12),
      window("running", "in_progress", 9, 11),
    ];
    expect(byNextUp({ items }).map((item) => item.id)).toEqual([
      "running",
      "next",
      "later",
      "cancelled-newer",
      "done-old",
    ]);
  });
});
