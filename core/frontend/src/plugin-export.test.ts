import { describe, expect, it } from "bun:test";
import { pickPluginExport } from "./plugin-export";

const plugin = (pluginId: string) => ({
  metadata: { pluginId },
  extensions: [],
});

describe("pickPluginExport", () => {
  it("takes the default export, even when named plugin exports exist", () => {
    const picked = pickPluginExport({
      mod: { other: plugin("other"), default: plugin("main") },
      label: "m",
    });
    expect(picked.metadata.pluginId).toBe("main");
  });

  it("takes the single named plugin export when there is no default", () => {
    const picked = pickPluginExport({
      mod: { helper: () => 1, solo: plugin("solo") },
      label: "m",
    });
    expect(picked.metadata.pluginId).toBe("solo");
  });

  it("errors on several named plugins and no default, naming them", () => {
    expect(() =>
      pickPluginExport({
        mod: { a: plugin("a"), b: plugin("b") },
        label: "pkg",
      }),
    ).toThrow(/pkg exports 2 frontend plugins \(a, b\) and no default/);
  });

  it("errors loudly on a module with no plugin", () => {
    expect(() => pickPluginExport({ mod: { x: 1 }, label: "pkg" })).toThrow(
      /pkg exports no FrontendPlugin/,
    );
    expect(() => pickPluginExport({ mod: undefined, label: "pkg" })).toThrow();
  });
});
