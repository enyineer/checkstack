import { describe, expect, it } from "bun:test";
import {
  evaluateGate,
  type Gate,
  type GatePrincipal,
  NO_TEAM_GRANTS,
  teamGrantTypes,
} from "@checkstack/common";
import { catalogAccess, SystemTabIds, SystemTabsSlot } from "@checkstack/catalog-common";
import { DependencyApi, dependencyAccess } from "@checkstack/dependency-common";
import { dependencySystemHubExtensions } from "./system-hub";

/**
 * The Dependencies tab is gated by the hub's `useHubReadAccess` on the tab's
 * `readGate`, which `defineSystemTab` derives from the tab's query procedure
 * (`{ procedure }`), so the tab is visible for exactly the callers the query
 * itself admits. These tests pin that derivation and the per-caller verdicts.
 */
const procedure = DependencyApi.contract.listSystemDependencies;

const GLOBAL_READ = [
  dependencyAccess.dependency.read.qualifiedId,
  catalogAccess.system.read.qualifiedId,
];

function principal(overrides: Partial<GatePrincipal>): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: false,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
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
      name: "a holder of the global read rules",
      facts: principal({ accessRules: GLOBAL_READ }),
      visible: true,
    },
    {
      // The query needs BOTH: the dependency rule and access to the system.
      name: "a holder of the dependency rule who may read no system",
      facts: principal({ accessRules: [dependencyAccess.dependency.read.qualifiedId] }),
      visible: false,
    },
    { name: "an admin", facts: principal({ accessRules: ["*"] }), visible: true },
    {
      // The query is `parent` on catalog.system: a grant on a dependency edge
      // alone does not admit the caller, so the tab stays hidden for them.
      name: "a team-scoped user with a team grant only on the dependency type",
      facts: principal({
        isInAnyTeam: true,
        teamGrants: teamGrantTypes({ manage: ["dependency.dependency"], create: ["dependency.dependency"] }),
      }),
      visible: false,
    },
    {
      name: "a team-scoped user with a team grant on the system",
      facts: principal({
        isInAnyTeam: true,
        teamGrants: teamGrantTypes({ manage: ["catalog.system"], create: ["catalog.system"] }),
      }),
      visible: true,
    },
    {
      name: "a signed-in user with no rule and no grant",
      facts: principal({}),
      visible: false,
    },
    {
      name: "a guest holding the anonymous read rules",
      facts: principal({ isAuthenticated: false, accessRules: GLOBAL_READ }),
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
