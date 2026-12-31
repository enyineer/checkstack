import { describe, expect, it } from "bun:test";
import { isValidatedOnPublish } from "./check-plugin-pack.logic";

describe("isValidatedOnPublish", () => {
  it("selects a published package with a pack script", () => {
    expect(
      isValidatedOnPublish({
        packageJson: { name: "@checkstack/x-common", scripts: { pack: "plugin-pack" } },
      }),
    ).toEqual({ name: "@checkstack/x-common" });
  });

  it("skips packages without a pack script, private ones and junk", () => {
    expect(isValidatedOnPublish({ packageJson: { name: "a", scripts: {} } })).toBeUndefined();
    expect(
      isValidatedOnPublish({
        packageJson: { name: "a", private: true, scripts: { pack: "plugin-pack" } },
      }),
    ).toBeUndefined();
    expect(isValidatedOnPublish({ packageJson: null })).toBeUndefined();
  });
});
