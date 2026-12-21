import { describe, expect, it } from "bun:test";
import { formatClock } from "../utils/clock";
import {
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
    ).toBe(`May 3, ${formatClock(new Date(2026, 4, 3, 14, 0))} - ${formatClock(new Date(2026, 4, 3, 16, 30))}`);
  });
  it("shows both dates across midnight", () => {
    expect(
      formatWindowRange({
        startAt: new Date(2026, 4, 3, 22, 0),
        endAt: new Date(2026, 4, 4, 2, 0),
      }),
    ).toBe(`May 3, ${formatClock(new Date(2026, 4, 3, 22, 0))} - May 4, ${formatClock(new Date(2026, 4, 4, 2, 0))}`);
  });
});
