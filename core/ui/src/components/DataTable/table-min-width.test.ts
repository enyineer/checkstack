import { describe, expect, it } from "bun:test";
import { FLEX_COLUMN_MIN, tableMinWidth } from "./table-min-width";

describe("tableMinWidth", () => {
  it("fixed layout: sums declared widths and floors every flexible column", () => {
    expect(
      tableMinWidth({
        columns: [{ width: "5rem" }, {}, { width: "14rem" }],
        fixedLayout: true 
      }),
    ).toBe(`calc(5rem + ${FLEX_COLUMN_MIN} + 14rem)`);
  });

  it("auto layout floors a truncating column, which would otherwise shrink to zero", () => {
    expect(
      tableMinWidth({ columns: [{ truncate: true }, {}], fixedLayout: false  }),
    ).toBe(`calc(${FLEX_COLUMN_MIN} + 0px)`);
  });

  it("auto layout without truncation needs no floor", () => {
    expect(
      tableMinWidth({ columns: [{}, { width: "4rem" }], fixedLayout: false  }),
    ).toBeUndefined();
  });
});
