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
});
