import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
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
      context: context("acme.shell"),
      owner: { pluginId: "acme" },
    });
    expect(catalog.get({ id: "acme.shell" })?.id).toBe("acme.shell");
    expect(catalog.list().map((c) => c.id)).toEqual(["acme.shell"]);
  });

  it("keeps the built-in ids for their plugin and wants every other one qualified", () => {
    const catalog = createScriptContextCatalog();
    catalog.register({
      context: context("healthcheck-script"),
      owner: { pluginId: "healthcheck", firstParty: true },
    });
    for (const id of ["healthcheck-script", "automation-action-script", "healthcheck.other"]) {
      expect(() =>
        catalog.register({ context: context(id), owner: { pluginId: "second" } }),
      ).toThrow(/'second'/);
    }
  });

  it("drops a plugin's contexts when it is uninstalled", () => {
    const catalog = createScriptContextCatalog();
    catalog.register({
      context: context("ctx-gone.shell"),
      owner: { pluginId: "ctx-gone" },
    });
    catalog.register({
      context: context("ctx-kept.shell"),
      owner: { pluginId: "ctx-kept" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "ctx-gone" });
    expect(catalog.list().map((c) => c.id)).toEqual(["ctx-kept.shell"]);
  });
});
