import { describe, it, expect } from "bun:test";
import { defineResource } from "@checkstack/common";
import { AiSystemScopeRegistry } from "./system-scope";

const scope = defineResource({ pluginId: "catalog" }, "system", { label: "System", levels: {
    read: { description: "View systems" },
    manage: { description: "Manage systems" },
  } }).rules;

describe("AiSystemScopeRegistry", () => {
  it("fails with a clear message when no plugin contributed a system scope", () => {
    expect(() => new AiSystemScopeRegistry().ruleFor({ action: "read" })).toThrow(
      "No plugin registered an AI system scope",
    );
  });

  it("returns the contributed rule per action", () => {
    const registry = new AiSystemScopeRegistry();
    registry.registerSystemScope(scope);
    expect(registry.ruleFor({ action: "read" })).toBe(scope.read);
    expect(registry.ruleFor({ action: "manage" })).toBe(scope.manage);
  });
});
