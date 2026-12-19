import { describe, expect, it } from "bun:test";
import {
  presentPluginSource,
  presentPluginStatus,
} from "./pluginDisplay.logic";

describe("presentPluginStatus", () => {
  it("labels runtime-installed plugins 'runtime'", () => {
    expect(presentPluginStatus({ isUninstallable: true })).toEqual({
      label: "runtime",
    });
  });

  it("labels bundled core plugins 'core'", () => {
    expect(presentPluginStatus({ isUninstallable: false })).toEqual({
      label: "core",
    });
  });
});

describe("presentPluginSource", () => {
  it("returns the source type for runtime plugins", () => {
    expect(
      presentPluginSource({
        source: { type: "npm", packageName: "@acme/plugin" },
      }),
    ).toBe("npm");
    expect(
      presentPluginSource({
        source: { type: "github", owner: "acme", repo: "plugin", tag: "v1" },
      }),
    ).toBe("github");
  });

  it("returns 'monorepo' when there is no source", () => {
    expect(presentPluginSource({ source: null })).toBe("monorepo");
  });
});
