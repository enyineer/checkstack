import { describe, expect, it } from "bun:test";
import { buildInstallSource } from "./installSource.logic";

describe("buildInstallSource", () => {
  it("uses the installer id as the type and keeps filled fields", () => {
    expect(
      buildInstallSource({
        id: "npm",
        values: { packageName: "@acme/p", version: "1.0.0" },
      }),
    ).toEqual({ type: "npm", packageName: "@acme/p", version: "1.0.0" });
  });

  it("drops blank optional fields instead of sending empty strings", () => {
    expect(
      buildInstallSource({
        id: "github",
        values: {
          owner: "o",
          repo: "r",
          tag: "v1",
          assetName: "",
          apiBaseUrl: undefined,
        },
      }),
    ).toEqual({ type: "github", owner: "o", repo: "r", tag: "v1" });
  });

  it("works for a contributed, plugin-qualified source id", () => {
    expect(
      buildInstallSource({ id: "acme.artifactory", values: { repo: "libs" } }),
    ).toEqual({ type: "acme.artifactory", repo: "libs" });
  });

  it("a type field in the values cannot override the installer id", () => {
    expect(
      buildInstallSource({ id: "npm", values: { type: "evil" } }).type,
    ).toBe("npm");
  });
});
