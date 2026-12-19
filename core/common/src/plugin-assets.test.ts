import { describe, expect, it } from "bun:test";
import { parsePluginAssetPath, pluginAssetBase } from "./plugin-assets";

describe("pluginAssetBase", () => {
  it("puts the version in the base of a versioned remote", () => {
    expect(
      pluginAssetBase({ packageName: "@acme/widget", version: "1.2.0" }),
    ).toBe("/assets/plugins/@acme/widget/@1.2.0/");
  });

  it("keeps the unversioned base of older builds", () => {
    expect(pluginAssetBase({ packageName: "widget" })).toBe(
      "/assets/plugins/widget/",
    );
  });
});

describe("parsePluginAssetPath", () => {
  it("reads a scoped package, its version and the file", () => {
    expect(
      parsePluginAssetPath({
        requestPath: "/assets/plugins/@acme/widget/@1.2.0/assets/index-x.js",
      }),
    ).toEqual({
      packageName: "@acme/widget",
      version: "1.2.0",
      assetPath: "assets/index-x.js",
    });
  });

  it("reads an unversioned path of an older build", () => {
    expect(
      parsePluginAssetPath({
        requestPath: "/assets/plugins/widget/mf-manifest.json",
      }),
    ).toEqual({
      packageName: "widget",
      version: undefined,
      assetPath: "mf-manifest.json",
    });
  });

  it("round-trips a prerelease version", () => {
    const base = pluginAssetBase({
      packageName: "@acme/widget",
      version: "2.0.0-rc.1+build.5",
    });
    expect(
      parsePluginAssetPath({ requestPath: `${base}remoteEntry.js` })?.version,
    ).toBe("2.0.0-rc.1+build.5");
  });

  it("rejects traversal and paths without a file", () => {
    expect(
      parsePluginAssetPath({ requestPath: "/assets/plugins/@acme/widget/../x" }),
    ).toBeUndefined();
    expect(
      parsePluginAssetPath({ requestPath: "/assets/plugins/@acme/widget/@1.0.0/" }),
    ).toBeUndefined();
    expect(
      parsePluginAssetPath({ requestPath: "/assets/plugins/@acme/widget" }),
    ).toBeUndefined();
    expect(
      parsePluginAssetPath({ requestPath: "/assets/plugins/@acme/widget/@%E0%A4%A/x.js" }),
    ).toBeUndefined();
  });
});
