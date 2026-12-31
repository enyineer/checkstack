import { describe, expect, it } from "bun:test";
import { tableDensity } from "./table-density.logic";

describe("tableDensity", () => {
  it("is comfortable when every column gets room", () => {
    expect(tableDensity({ width: 720, columnCount: 5 })).toBe("comfortable");
  });
  it("is compact for a narrow panel (a 6-column SLO table in a third-width panel)", () => {
    expect(tableDensity({ width: 560, columnCount: 6 })).toBe("compact");
  });
  it("stacks each row into a card when even compact columns cannot fit (7 columns on a phone)", () => {
    expect(tableDensity({ width: 340, columnCount: 7 })).toBe("stacked");
  });
  it("never stacks a table of three columns or fewer", () => {
    expect(tableDensity({ width: 150, columnCount: 3 })).toBe("compact");
  });
  it("ignores an empty table", () => {
    expect(tableDensity({ width: 100, columnCount: 0 })).toBe("comfortable");
  });
});
