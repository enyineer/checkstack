import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { describe, it, expect } from "bun:test";
import { defineResource } from "@checkstack/common";
import { AiSystemScopeRegistry } from "./system-scope";

const rules = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system", label: "System", labelPlural: "Systems", levels: {
    read: { description: "View systems" },
    manage: { description: "Manage systems" },
  } }).rules;
const scope = { scopes: { system: rules } };

describe("AiSystemScopeRegistry ownership", () => {
  it("throws when a second plugin claims the system scope, naming both", () => {
    const registry = new AiSystemScopeRegistry();
    registry.forOwner({ pluginId: "catalog" }).register(scope);
    expect(() =>
      registry.forOwner({ pluginId: "rogue" }).register(scope),
    ).toThrow(/'catalog'.*'rogue'/);
  });

  it("drops the scope when the owner is uninstalled", () => {
    const registry = new AiSystemScopeRegistry();
    const handle = registry.forOwner({ pluginId: "scope-owner" });
    handle.register(scope);
    unregisterAllRegistriesByOwner({ pluginId: "scope-owner" });
    expect(() => registry.ruleFor({ kind: "system", action: "read" })).toThrow(
      "No plugin registered an AI scope for \"system\"",
    );
  });
});

describe("AiSystemScopeRegistry", () => {
  it("fails with a clear message when no plugin contributed a system scope", () => {
    expect(() => new AiSystemScopeRegistry().ruleFor({ kind: "system", action: "read" })).toThrow(
      "No plugin registered an AI scope for \"system\"",
    );
  });

  it("returns the contributed rule per action", () => {
    const registry = new AiSystemScopeRegistry();
    registry.register({ scopes: scope.scopes });
    expect(registry.ruleFor({ kind: "system", action: "read" })).toBe(rules.read);
    expect(registry.ruleFor({ kind: "system", action: "manage" })).toBe(rules.manage);
  });

  it("keeps one owner per scope kind but lets another plugin contribute a different kind", () => {
    const registry = new AiSystemScopeRegistry();
    registry.forOwner({ pluginId: "catalog" }).register(scope);
    registry.forOwner({ pluginId: "environments" }).register({ scopes: { environment: rules } });
    expect(registry.ruleFor({ kind: "environment", action: "read" })).toBe(rules.read);
    expect(() =>
      registry.forOwner({ pluginId: "rogue" }).register({ scopes: { environment: rules } }),
    ).toThrow(/'environments'.*'rogue'/);
  });

  it("maps operate to the manage rule and rejects an unknown kind", () => {
    const registry = new AiSystemScopeRegistry();
    registry.register({ scopes: scope.scopes });
    expect(registry.ruleFor({ kind: "system", action: "operate" })).toBe(rules.manage);
    expect(() => registry.ruleFor({ kind: "team", action: "read" })).toThrow(/"team"/);
  });
});
