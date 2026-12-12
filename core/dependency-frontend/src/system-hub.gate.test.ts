import { describe, expect, it } from "bun:test";
import { evaluateGate, type Gate, type GatePrincipal } from "@checkstack/common";
import { SystemTabIds, SystemTabsSlot } from "@checkstack/catalog-common";
import { DependencyApi, dependencyAccess } from "@checkstack/dependency-common";
import { dependencySystemHubExtensions } from "./system-hub";

/**
 * The Dependencies tab is gated by the hub's `useHubReadAccess` on the tab's
 * `readGate`, which `defineSystemTab` derives from the tab's query procedure
 * (`{ procedure }`), so the tab is visible for exactly the callers the query
 * itself admits. These tests pin that derivation and the per-caller verdicts.
 */
const procedure = DependencyApi.contract.listSystemDependencies;

function principal(overrides: Partial<GatePrincipal>): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    manageableTypes: new Set<string>(),
    ...overrides,
  };
}

function tabGate(): Gate | undefined {
  const tab = dependencySystemHubExtensions.find(
    (extension) =>
      extension.slot.id === SystemTabsSlot.id &&
      (extension.metadata as { id?: string } | undefined)?.id ===
        SystemTabIds.dependencies,
  );
  return (tab?.metadata as { readGate?: Gate } | undefined)?.readGate;
}

describe("dependencies tab read gate", () => {
  it("is the { procedure } gate of the tab's query", () => {
    expect(tabGate()).toEqual({ procedure });
  });

  const callers: Array<{ name: string; facts: GatePrincipal; visible: boolean }> = [
    {
      name: "a holder of the global read rule",
      facts: principal({ accessRules: [dependencyAccess.dependency.read.qualifiedId] }),
      visible: true,
    },
    { name: "an admin", facts: principal({ accessRules: ["*"] }), visible: true },
    {
      // The query is `parent` on catalog.system: a grant on a dependency edge
      // alone does not admit the caller, so the tab stays hidden for them.
      name: "a team-scoped user with a team grant only on the dependency type",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set(["dependency.dependency"]),
      }),
      visible: false,
    },
    {
      name: "a team-scoped user with a team grant on the system",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set(["catalog.system"]),
      }),
      visible: true,
    },
    {
      name: "a signed-in user with no rule and no grant",
      facts: principal({}),
      visible: false,
    },
    {
      name: "a guest holding the anonymous read rule",
      facts: principal({
        isAuthenticated: false,
        accessRules: [dependencyAccess.dependency.read.qualifiedId],
      }),
      visible: true,
    },
    {
      name: "a guest with nothing",
      facts: principal({ isAuthenticated: false }),
      visible: false,
    },
  ];

  for (const { name, facts, visible } of callers) {
    it(`${name} ${visible ? "sees" : "does not see"} the tab`, () => {
      const gate = tabGate();
      expect(gate).toBeDefined();
      if (!gate) return;
      expect(evaluateGate({ gate, principal: facts })).toBe(visible);
    });
  }
});
