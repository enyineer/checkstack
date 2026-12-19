import { describe, expect, it } from "bun:test";
import { FLEX_COLUMN_MIN, tableMinWidth } from "./table-min-width";

describe("tableMinWidth", () => {
  it("fixed layout: sums declared widths and floors every flexible column", () => {
    expect(
      tableMinWidth({
        columns: [{ width: "5rem" }, {}, { width: "14rem" }],
        fixedLayout: true,
        includeDesktopOnly: true,
      }),
    ).toBe(`calc(5rem + ${FLEX_COLUMN_MIN} + 14rem)`);
  });

  it("leaves desktop-only columns out below md", () => {
    const columns = [{ width: "5rem" }, {}, { width: "9rem", desktopOnly: true }];
    expect(tableMinWidth({ columns, fixedLayout: true, includeDesktopOnly: false })).toBe(
      `calc(5rem + ${FLEX_COLUMN_MIN})`,
    );
    expect(tableMinWidth({ columns, fixedLayout: true, includeDesktopOnly: true })).toBe(
      `calc(5rem + ${FLEX_COLUMN_MIN} + 9rem)`,
    );
  });

  it("auto layout floors a truncating column, which would otherwise shrink to zero", () => {
    expect(
      tableMinWidth({ columns: [{ truncate: true }, {}], fixedLayout: false, includeDesktopOnly: true }),
    ).toBe(`calc(${FLEX_COLUMN_MIN} + 0px)`);
  });

  it("auto layout without truncation needs no floor", () => {
    expect(
      tableMinWidth({ columns: [{}, { width: "4rem" }], fixedLayout: false, includeDesktopOnly: true }),
    ).toBeUndefined();
  });
});
