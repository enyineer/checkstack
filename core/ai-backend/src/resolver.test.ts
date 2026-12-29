import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type { AuthUser, RealUser } from "@checkstack/backend-api";
import { type RegisteredAiTool } from "@checkstack/ai-backend-api";
import { createAiToolRegistry } from "./tool-registry";
import {
  createAiToolResolver,
  isAllowedByTeamGrant,
  principalSatisfiesRules,
} from "./resolver";

describe("principalSatisfiesRules level implication", () => {
  test("a higher level of the same resource satisfies a lower-level requirement", () => {
    expect(
      principalSatisfiesRules({
        principalAccessRules: ["incident.incident.manage"],
        requiredAccessRules: ["incident.incident.read"],
      }),
    ).toBe(true);
    expect(
      principalSatisfiesRules({
        principalAccessRules: ["incident.incident.read"],
        requiredAccessRules: ["incident.incident.manage"],
      }),
    ).toBe(false);
  });
});

function tool(
  name: string,
  requiredAccessRules: string[],
): RegisteredAiTool {
  return {
    id: name,
    label: "Test tool",
    description: name,
    effect: "read",
    input: z.object({}),
    requiredAccessRules,
    execute: () => Promise.resolve({}),
  };
}

function userWith(accessRules: string[]): AuthUser {
  return { type: "user", id: "u1", accessRules };
}

describe("createAiToolResolver.resolveTools", () => {
  test("a principal lacking automation.manage never sees automation.propose", () => {
    const registry = createAiToolRegistry();
    registry.register(
      tool("automation_propose", ["automation.automation.manage"]),
    );
    registry.register(tool("incident_list", ["incident.incident.read"]));
    const resolver = createAiToolResolver({ registry });

    const principal = userWith(["incident.incident.read"]);
    const names = resolver.resolveTools(principal).map((t) => t.id);

    expect(names).toEqual(["incident_list"]);
    expect(names).not.toContain("automation_propose");
  });

  test("an admin (accessRules ['*']) sees all tools", () => {
    const registry = createAiToolRegistry();
    registry.register(
      tool("automation_propose", ["automation.automation.manage"]),
    );
    registry.register(tool("incident_list", ["incident.incident.read"]));
    const resolver = createAiToolResolver({ registry });

    const names = resolver
      .resolveTools(userWith(["*"]))
      .map((t) => t.id)
      .sort();

    expect(names).toEqual(["automation_propose", "incident_list"]);
  });

  test("a service principal (no access rules) sees no tools", () => {
    const registry = createAiToolRegistry();
    registry.register(tool("incident_list", ["incident.incident.read"]));
    const resolver = createAiToolResolver({ registry });

    const service: AuthUser = { type: "service", pluginId: "automation" };
    expect(resolver.resolveTools(service)).toEqual([]);
  });

  test("a tool requiring MULTIPLE rules needs ALL of them", () => {
    const registry = createAiToolRegistry();
    registry.register(
      tool("multi", ["incident.incident.read", "catalog.system.read"]),
    );
    const resolver = createAiToolResolver({ registry });

    expect(
      resolver.resolveTools(userWith(["incident.incident.read"])),
    ).toEqual([]);
    expect(
      resolver
        .resolveTools(
          userWith(["incident.incident.read", "catalog.system.read"]),
        )
        .map((t) => t.id),
    ).toEqual(["multi"]);
  });
});

describe("isAllowed mirrors autoAuthMiddleware's global-rule check", () => {
  // Replicates the EXACT predicate autoAuthMiddleware applies to global rules
  // (rpc.ts:258-260): rules.includes("*") || rules.includes(qualifiedId).
  function middlewareWouldAllow(
    rules: string[],
    requiredAccessRules: string[],
  ): boolean {
    return requiredAccessRules.every(
      (rule) => rules.includes("*") || rules.includes(rule),
    );
  }

  const ruleUniverse = ["a.read", "b.read", "c.manage"];
  const principalSets: string[][] = [
    [],
    ["*"],
    ["a.read"],
    ["a.read", "b.read"],
    ["c.manage"],
    ["a.read", "b.read", "c.manage"],
  ];
  const toolRuleSets: string[][] = [
    [],
    ["a.read"],
    ["a.read", "b.read"],
    ["c.manage"],
    ["a.read", "c.manage"],
    ruleUniverse,
  ];

  test("isAllowed == middleware decision for the full matrix", () => {
    const registry = createAiToolRegistry();
    const resolver = createAiToolResolver({ registry });

    for (const rules of principalSets) {
      for (const required of toolRuleSets) {
        const principal = userWith(rules);
        const t = tool("t", required);
        const expected = middlewareWouldAllow(rules, required);
        expect(resolver.isAllowed({ principal, tool: t })).toBe(expected);
        expect(
          principalSatisfiesRules({
            principalAccessRules: rules,
            requiredAccessRules: required,
          }),
        ).toBe(expected);
      }
    }
  });

  test("narrowing can never widen: a subset principal allows a subset of tools", () => {
    const registry = createAiToolRegistry();
    registry.register(tool("t1", ["a.read"]));
    registry.register(tool("t2", ["b.read"]));
    registry.register(tool("t3", ["c.manage"]));
    const resolver = createAiToolResolver({ registry });

    const full = userWith(["a.read", "b.read", "c.manage"]);
    const narrowed = userWith(["a.read"]); // a narrowed token: strict subset

    const fullNames = new Set(resolver.resolveTools(full).map((t) => t.id));
    const narrowedNames = resolver.resolveTools(narrowed).map((t) => t.id);

    // Every tool the narrowed principal sees is also seen by the full
    // principal — narrowing only ever removes tools.
    for (const name of narrowedNames) {
      expect(fullNames.has(name)).toBe(true);
    }
    expect(narrowedNames).toEqual(["t1"]);
  });
});

describe("team-grant aware tool visibility", () => {
  const teamTool = (): RegisteredAiTool => ({
    ...tool("healthcheck_update", ["healthcheck.healthcheck.manage"]),
    teamGate: {
      ruleId: "healthcheck.healthcheck.manage",
      objectType: "healthcheck.healthcheck",
      action: "manage",
    },
  });

  const build = ({ grants }: { grants: string[] }) => {
    const registry = createAiToolRegistry();
    registry.register(teamTool());
    registry.register(tool("auth_getRoles", ["auth.roles.read"]));
    const calls: string[] = [];
    const resolver = createAiToolResolver({
      registry,
      getTeamGrants: () => ({
        hasTypeGrant: ({ objectType, action }) => {
          calls.push(`${objectType}:${action}`);
          return Promise.resolve(grants.includes(`${objectType}:${action}`));
        },
      }),
    });
    return { resolver, calls };
  };

  test("a team-only manager (no global rule) is offered the tool", async () => {
    const { resolver } = build({ grants: ["healthcheck.healthcheck:manage"] });
    const names = (await resolver.resolveToolsAsync(userWith([]))).map(
      (t) => t.id,
    );
    expect(names).toEqual(["healthcheck_update"]);
  });

  test("an operate-level tool follows the team's Responder verdict, not manage", async () => {
    const registry = createAiToolRegistry();
    registry.register({
      ...tool("incident_resolve", ["incident.incident.operate"]),
      teamGate: {
        ruleId: "incident.incident.operate",
        objectType: "incident.incident",
        action: "operate",
      },
    });
    const resolverFor = (grants: string[]) =>
      createAiToolResolver({
        registry,
        getTeamGrants: () => ({
          hasTypeGrant: ({ objectType, action }) =>
            Promise.resolve(grants.includes(`${objectType}:${action}`)),
        }),
      });
    // A Responder (operate) is offered it; a Viewer-only team (read) is not.
    expect(
      (await resolverFor(["incident.incident:operate"]).resolveToolsAsync(userWith([]))).map(
        (t) => t.id,
      ),
    ).toEqual(["incident_resolve"]);
    expect(
      await resolverFor(["incident.incident:read"]).resolveToolsAsync(userWith([])),
    ).toEqual([]);
  });

  test("a user with neither the rule nor a grant does not get it", async () => {
    const { resolver } = build({ grants: [] });
    expect(await resolver.resolveToolsAsync(userWith([]))).toEqual([]);
  });

  test("the global-only tool is never opened by a team grant", async () => {
    const { resolver } = build({ grants: ["auth.roles:read"] });
    const names = (await resolver.resolveToolsAsync(userWith([]))).map(
      (t) => t.id,
    );
    expect(names).not.toContain("auth_getRoles");
  });

  test("a global rule holder needs no grant lookup", async () => {
    const { resolver, calls } = build({ grants: [] });
    const names = (
      await resolver.resolveToolsAsync(
        userWith(["healthcheck.healthcheck.manage"]),
      )
    ).map((t) => t.id);
    expect(names).toEqual(["healthcheck_update"]);
    expect(calls).toEqual([]);
  });

  test("a failing grant lookup fails closed", async () => {
    const registry = createAiToolRegistry();
    registry.register(teamTool());
    const resolver = createAiToolResolver({
      registry,
      getTeamGrants: () => ({
        hasTypeGrant: () => Promise.reject(new Error("db down")),
      }),
    });
    expect(await resolver.resolveToolsAsync(userWith([]))).toEqual([]);
  });

  test("a service principal never gets a team-gated tool", async () => {
    const { resolver } = build({ grants: ["healthcheck.healthcheck:manage"] });
    const service: AuthUser = { type: "service", pluginId: "automation" };
    expect(await resolver.resolveToolsAsync(service)).toEqual([]);
  });

  test("isAllowedAsync agrees with resolveToolsAsync", async () => {
    const { resolver } = build({ grants: ["healthcheck.healthcheck:manage"] });
    expect(
      await resolver.isAllowedAsync({
        principal: userWith([]),
        tool: teamTool(),
      }),
    ).toBe(true);
  });
});

describe("tools a delegated credential may see", () => {
  const holder = (
    credential?: RealUser["credential"],
    accessRules = ["*"],
  ): RealUser => ({ type: "user", id: "u1", accessRules, credential });
  const app: RealUser["credential"] = {
    kind: "oauth-token",
    scopes: ["incident.incident.read"],
    grantedRules: ["incident.incident.read"],
    maxEffect: "destructive",
  };

  test("an interactive-only tool is offered to the user's own session only", () => {
    const registry = createAiToolRegistry();
    registry.register({ ...tool("channel_propose", []), interactiveOnly: true });
    const resolver = createAiToolResolver({ registry });
    const names = (principal: AuthUser) =>
      resolver.resolveTools(principal).map((t) => t.id);
    expect(names(holder())).toEqual(["channel_propose"]);
    expect(names(holder({ kind: "personal-access-token", tokenId: "t1" }))).toEqual([]);
    expect(names(holder(app))).toEqual([]);
  });

  test("a team role opens a tool only when the token was granted its rule", async () => {
    const allowed = (rule: string) =>
      isAllowedByTeamGrant({
        principal: holder(app, []),
        tool: {
          ...tool("x", [rule]),
          teamGate: {
            ruleId: rule,
            objectType: rule.split(".").slice(0, 2).join("."),
            action: "read",
          },
        },
        hasTypeGrant: async () => true,
      });
    expect(await allowed("incident.incident.read")).toBe(true);
    expect(await allowed("catalog.system.read")).toBe(false);
  });
});
