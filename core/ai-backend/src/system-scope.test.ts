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
    registry.register(scope);
    expect(registry.ruleFor({ action: "read" })).toBe(scope.read);
    expect(registry.ruleFor({ action: "manage" })).toBe(scope.manage);
  });

  it("hands every contributed system-deletion subscriber the listener, in registration order", async () => {
    const registry = new AiSystemScopeRegistry();
    const seen: string[] = [];
    registry.provideSystemDeletions((listener) => {
      void listener({ systemId: "first" });
      seen.push("subscribed-1");
    });
    registry.provideSystemDeletions(() => {
      seen.push("subscribed-2");
    });

    const deleted: string[] = [];
    registry.connectSystemDeletions(async ({ systemId }) => {
      deleted.push(systemId);
    });

    expect(seen).toEqual(["subscribed-1", "subscribed-2"]);
    expect(deleted).toEqual(["first"]);
  });
});
