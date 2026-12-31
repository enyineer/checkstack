import { describe, expect, it } from "bun:test";
import { providerDisplayName } from "./provider-name";

describe("providerDisplayName", () => {
  it("shows the configured name with the target as secondary text", () => {
    expect(
      providerDisplayName({
        config: { displayName: "Acme Backstage" },
        target: "https://backstage.acme.dev",
      }),
    ).toEqual({ name: "Acme Backstage", secondary: "https://backstage.acme.dev" });
  });

  it("falls back to the target when there is no usable name", () => {
    for (const config of [undefined, null, {}, { displayName: "  " }, { displayName: 3 }]) {
      expect(providerDisplayName({ config, target: "acme/platform" })).toEqual({
        name: "acme/platform",
        secondary: undefined,
      });
    }
  });
});
