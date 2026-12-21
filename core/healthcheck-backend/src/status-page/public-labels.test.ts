import { describe, expect, it } from "bun:test";
import { systemHealthPublicLabels } from "./widgets";

describe("systemHealthPublicLabels", () => {
  it("returns only the labels the page author set, keyed by system id", () => {
    expect(
      systemHealthPublicLabels({
        config: { items: [{ systemId: "a", label: "Storefront" }, { systemId: "b" }] },
      } as never),
    ).toEqual({ a: "Storefront" });
  });

  it("omits items whose label is empty so the page falls back to the catalog name", () => {
    expect(
      systemHealthPublicLabels({
        config: { items: [{ systemId: "a", label: "" }, { systemId: "b" }] },
      } as never),
    ).toEqual({});
  });

  it("names no systems for an empty widget", () => {
    expect(systemHealthPublicLabels({ config: { items: [] } } as never)).toEqual({});
  });
});
