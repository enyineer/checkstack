import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api";
import { describe, expect, it } from "bun:test";
import type { ScriptContextDefinition } from "@checkstack/ai-backend-api";
import { createScriptContextCatalog } from "./script-contexts";

const context = (id: string): ScriptContextDefinition => ({
  id,
  label: id,
  language: "shell",
  allowsManagedPackages: false,
  starterExample: "echo hi",
});

describe("script context catalog", () => {
  it("serves a contributed context by id and lists them all", () => {
    const catalog = createScriptContextCatalog();
    catalog.register({
      context: context("acme-shell"),
      owner: { pluginId: "acme" },
    });
    expect(catalog.get({ id: "acme-shell" })?.id).toBe("acme-shell");
    expect(catalog.list().map((c) => c.id)).toEqual(["acme-shell"]);
  });

  it("throws when two plugins claim one context id, naming both", () => {
    const catalog = createScriptContextCatalog();
    catalog.register({
      context: context("shared-shell"),
      owner: { pluginId: "first" },
    });
    expect(() =>
      catalog.register({
        context: context("shared-shell"),
        owner: { pluginId: "second" },
      }),
    ).toThrow(/'first'.*'second'/);
  });

  it("drops a plugin's contexts when it is uninstalled", () => {
    const catalog = createScriptContextCatalog();
    catalog.register({
      context: context("gone-shell"),
      owner: { pluginId: "ctx-gone" },
    });
    catalog.register({
      context: context("kept-shell"),
      owner: { pluginId: "ctx-kept" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "ctx-gone" });
    expect(catalog.list().map((c) => c.id)).toEqual(["kept-shell"]);
  });
});
