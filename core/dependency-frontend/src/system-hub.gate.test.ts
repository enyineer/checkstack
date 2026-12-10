import { describe, expect, it } from "bun:test";
import {
  evaluateGate,
  qualifyResourceType,
  resolveProcedureGate,
  type GatePrincipal,
} from "@checkstack/common";
import { systemTabReadAccess } from "@checkstack/catalog-common";
import { DependencyApi, dependencyAccess } from "@checkstack/dependency-common";

/**
 * The Dependencies tab used to be gated by the query's own verdict
 * (`useGatedQuery`: the contract-derived `{ procedure }` gate). It is now gated
 * by the hub's `useHubReadAccess` on the rule DERIVED from the same procedure:
 * the global rule, or a team grant on the rule's resource type. These tests pin
 * that the two verdicts agree for every kind of caller, so the new gate hides
 * the tab from nobody who saw it before.
 */
const procedure = DependencyApi.contract.listSystemDependencies;
const rule = systemTabReadAccess({ procedure });
const objectType = qualifyResourceType(rule.pluginId, rule.resource);

/** What `useHubReadAccess` / `useCanAccessType` decides, over the same facts. */
function hubVerdict({ principal }: { principal: GatePrincipal }): boolean {
  const held = principal.accessRules.includes("*") ||
    principal.accessRules.includes(rule.qualifiedId);
  return held || principal.manageableTypes.has(objectType);
}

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

describe("dependencies tab read gate", () => {
  it("derives the dependency read rule and its resource type from the contract", () => {
    expect(rule.qualifiedId).toBe(dependencyAccess.dependency.read.qualifiedId);
    expect(String(objectType)).toBe("dependency.dependency");
    expect(resolveProcedureGate({ procedure }).objectType).toBe(objectType);
  });

  const callers: Array<{ name: string; facts: GatePrincipal; visible: boolean }> = [
    {
      name: "a holder of the global read rule",
      facts: principal({ accessRules: [dependencyAccess.dependency.read.qualifiedId] }),
      visible: true,
    },
    {
      name: "an admin",
      facts: principal({ accessRules: ["*"] }),
      visible: true,
    },
    {
      name: "a team-scoped user with a team grant on the dependency type and no global rule",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set([String(objectType)]),
      }),
      visible: true,
    },
    {
      name: "a team-scoped user whose only grant is on the system (not the dependency type)",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set(["catalog.system"]),
      }),
      visible: false,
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
    it(`${name}: new hub gate equals the old query gate (${visible ? "sees" : "does not see"} the tab)`, () => {
      const before = evaluateGate({ gate: { procedure }, principal: facts });
      expect(before).toBe(visible);
      expect(hubVerdict({ principal: facts })).toBe(before);
    });
  }
});
