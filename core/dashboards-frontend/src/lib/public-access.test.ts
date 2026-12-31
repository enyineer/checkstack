import { describe, expect, it } from "bun:test";
import { panelDataSourceIds } from "./public-access";

describe("panelDataSourceIds", () => {
  it("lists each data source once, in first-use order, skipping panels without queries", () => {
    expect(
      panelDataSourceIds({
        panels: [
          { queries: [{ dataSourceId: "a.one" }, { dataSourceId: "b.two" }] },
          { queries: undefined },
          { queries: [{ dataSourceId: "a.one" }, { dataSourceId: "c.three" }] },
        ] as never,
      }),
    ).toEqual(["a.one", "b.two", "c.three"]);
  });
});
