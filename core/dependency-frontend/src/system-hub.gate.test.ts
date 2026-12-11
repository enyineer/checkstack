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
 * The Dependencies tab is keyed by a SYSTEM id, so its query
 * (`listSystemDependencies`) is authorized `parent` on `catalog.system`: the
 * global dependency read rule, or a team grant on the system. (It used to be
 * `{ by: "id" }` on the dependency type with a system id, which 403'd team
 * members of the system and ignored the system's privacy.)
 *
 * The tab itself is gated by the hub's `useHubReadAccess({ rule, systemId })`:
 * the rule derived from the same procedure (global, or a team grant on its
 * type) OR a team grant on THIS system. These tests pin the safety property:
 * the tab gate never hides the tab from a caller the query admits.
 */
const procedure = DependencyApi.contract.listSystemDependencies;
const rule = systemTabReadAccess({ procedure });
const featureType = qualifyResourceType(rule.pluginId, rule.resource);

/**
 * What `useHubReadAccess` decides over the same facts. A team grant on the
 * system is modelled as a `catalog.system` team capability.
 */
function hubVerdict({ principal }: { principal: GatePrincipal }): boolean {
  const held =
    principal.accessRules.includes("*") ||
    principal.accessRules.includes(rule.qualifiedId);
  return (
    held ||
    principal.manageableTypes.has(featureType) ||
    principal.manageableTypes.has("catalog.system")
  );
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
  it("derives the dependency read rule from the contract and scopes on the system", () => {
    expect(rule.qualifiedId).toBe(dependencyAccess.dependency.read.qualifiedId);
    expect(String(featureType)).toBe("dependency.dependency");
    expect(String(resolveProcedureGate({ procedure }).objectType)).toBe(
      "catalog.system",
    );
  });

  const callers: Array<{ name: string; facts: GatePrincipal; query: boolean }> = [
    {
      name: "a holder of the global read rule",
      facts: principal({ accessRules: [dependencyAccess.dependency.read.qualifiedId] }),
      query: true,
    },
    {
      name: "an admin",
      facts: principal({ accessRules: ["*"] }),
      query: true,
    },
    {
      name: "a team member of the system (no global rule)",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set(["catalog.system"]),
      }),
      query: true,
    },
    {
      name: "a team-scoped user whose only grant is on a dependency edge",
      facts: principal({
        isInAnyTeam: true,
        manageableTypes: new Set([String(featureType)]),
      }),
      // An edge grant says nothing about which systems' edges you may list.
      query: false,
    },
    {
      name: "a signed-in user with no rule and no grant",
      facts: principal({}),
      query: false,
    },
    {
      name: "a guest holding the anonymous read rule",
      facts: principal({
        isAuthenticated: false,
        accessRules: [dependencyAccess.dependency.read.qualifiedId],
      }),
      query: true,
    },
    {
      name: "a guest with nothing",
      facts: principal({ isAuthenticated: false }),
      query: false,
    },
  ];

  for (const { name, facts, query } of callers) {
    it(`${name}: the query gate ${query ? "admits" : "refuses"} and the tab never hides an admitted read`, () => {
      expect(evaluateGate({ gate: { procedure }, principal: facts })).toBe(query);
      if (query) expect(hubVerdict({ principal: facts })).toBe(true);
    });
  }
});
