import { describe, expect, mock, test } from "bun:test";
import { ORPCError } from "@orpc/server";
import type { RpcClient } from "@checkstack/backend-api";
import type { TargetReader } from "@checkstack/automation-backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  createEnvironmentsTargetProvider,
  createGroupsTargetProvider,
  createSystemsTargetProvider,
  createTeamsTargetProvider,
  type CatalogTargetStore,
  type TargetAuthClient,
} from "./automation-targets";

// ─── Fixture ─────────────────────────────────────────────────────────────
//
// Systems s1..s5. Groups: g_pay {s1,s2}, g_web {s3}. Environments:
// e_prod {s1,s3}, e_stage {s2}. Teams: t_sre owns s4 directly, edits group
// g_web (so s3), views s5 (viewer: excluded); t_dev has no grants.

const SYSTEMS: Record<string, string> = {
  s1: "Checkout API",
  s2: "Payments DB",
  s3: "Web frontend",
  s4: "Pager bridge",
  s5: "Reporting",
};
const GROUPS: Record<string, { name: string; systems: string[] }> = {
  g_pay: { name: "Payments", systems: ["s1", "s2"] },
  g_web: { name: "Web", systems: ["s3"] },
};
const ENVIRONMENTS: Record<string, { name: string; systems: string[] }> = {
  e_prod: { name: "Production", systems: ["s1", "s3"] },
  e_stage: { name: "Staging", systems: ["s2"] },
};
const TEAMS: Record<string, string> = { t_sre: "SRE", t_dev: "Dev" };
/** relation tuples: team -> objectType -> objectId -> relation */
const GRANTS: Array<{
  teamId: string;
  objectType: string;
  objectId: string;
  relation: string;
}> = [
  { teamId: "t_sre", objectType: catalogResourceTypes.system, objectId: "s4", relation: "owner" },
  { teamId: "t_sre", objectType: catalogResourceTypes.group, objectId: "g_web", relation: "editor" },
  { teamId: "t_sre", objectType: catalogResourceTypes.system, objectId: "s5", relation: "viewer" },
  // A grant on a deleted system must not surface.
  { teamId: "t_sre", objectType: catalogResourceTypes.system, objectId: "gone", relation: "owner" },
];

function fakeStore(): CatalogTargetStore & { calls: string[] } {
  const calls: string[] = [];
  const tables = {
    systems: Object.keys(SYSTEMS),
    groups: Object.keys(GROUPS),
    environments: Object.keys(ENVIRONMENTS),
  };
  return {
    calls,
    existingIds: async ({ table, ids }) => {
      calls.push(`existingIds:${table}`);
      return [...new Set(ids)].filter((id) => tables[table].includes(id));
    },
    systemsInGroups: async ({ groupIds }) => {
      calls.push("systemsInGroups");
      return [...new Set(groupIds.flatMap((id) => GROUPS[id]?.systems ?? []))];
    },
    systemsInEnvironments: async ({ environmentIds }) => {
      calls.push("systemsInEnvironments");
      return [
        ...new Set(environmentIds.flatMap((id) => ENVIRONMENTS[id]?.systems ?? [])),
      ];
    },
    groupsContainingSystem: async ({ systemId, groupIds }) =>
      groupIds.filter((id) => GROUPS[id]?.systems.includes(systemId)),
    environmentsContainSystem: async ({ systemId, environmentIds }) =>
      environmentIds.some((id) => ENVIRONMENTS[id]?.systems.includes(systemId)),
  };
}

function fakeAuthClient(): TargetAuthClient {
  return {
    getTeams: mock(async () =>
      Object.entries(TEAMS).map(([id, name]) => ({ id, name })),
    ),
    listObjectsForTeams: mock(async ({ objectType, teamIds, relations }) => ({
      objectIds: GRANTS.filter(
        (grant) =>
          grant.objectType === objectType &&
          teamIds.includes(grant.teamId) &&
          (relations as string[]).includes(grant.relation),
      ).map((grant) => grant.objectId),
    })),
  };
}

const forbidden = () =>
  Promise.reject(new ORPCError("FORBIDDEN", { message: "no" }));

/**
 * A reader that sees `systems` (read scope), every group / environment unless
 * `noFacets`, and the `teams` it is in. Group member ids are stripped of
 * unreadable systems and counted in `hiddenSystemCount`, like the router.
 */
function fakeReader({
  systems,
  teams = [],
  noFacets = false,
  noSystems = false,
}: {
  systems: string[];
  teams?: string[];
  noFacets?: boolean;
  noSystems?: boolean;
}): TargetReader & { catalogCalls: Array<{ proc: string; input: unknown }> } {
  const catalogCalls: Array<{ proc: string; input: unknown }> = [];
  const readable = (id: string) => systems.includes(id);
  const byName = <T extends { name: string }>(
    rows: T[],
    input?: { query?: string; limit?: number },
  ) =>
    rows
      .filter(
        (row) =>
          !input?.query ||
          row.name.toLowerCase().includes(input.query.toLowerCase()),
      )
      .slice(0, input?.limit ?? rows.length);
  const catalog = {
    listSystems: async (input?: { query?: string; limit?: number }) => {
      catalogCalls.push({ proc: "listSystems", input });
      if (noSystems) return forbidden();
      return {
        systems: byName(
          Object.entries(SYSTEMS)
            .filter(([id]) => readable(id))
            .map(([id, name]) => ({ id, name })),
          input,
        ),
      };
    },
    listGroups: async (input?: { query?: string; limit?: number }) => {
      catalogCalls.push({ proc: "listGroups", input });
      if (noFacets) return forbidden();
      return byName(
        Object.entries(GROUPS).map(([id, group]) => ({
          id,
          name: group.name,
          systemIds: group.systems.filter((s) => readable(s)),
          hiddenSystemCount: group.systems.filter((s) => !readable(s)).length,
        })),
        input,
      );
    },
    listEnvironments: async (input?: { query?: string; limit?: number }) => {
      catalogCalls.push({ proc: "listEnvironments", input });
      if (noFacets) return forbidden();
      return byName(
        Object.entries(ENVIRONMENTS).map(([id, env]) => ({ id, name: env.name })),
        input,
      );
    },
  };
  const auth = {
    getTeams: async () =>
      Object.entries(TEAMS)
        .filter(([id]) => teams.includes(id))
        .map(([id, name]) => ({ id, name })),
  };
  return {
    catalogCalls,
    rpcClient: {
      forPlugin: (def: { pluginId: string }) =>
        def.pluginId === "auth" ? auth : catalog,
    } as unknown as RpcClient,
  };
}

const everything = fakeReader({ systems: Object.keys(SYSTEMS), teams: ["t_sre", "t_dev"] });

// ─── systems ─────────────────────────────────────────────────────────────

describe("systems target provider", () => {
  const provider = createSystemsTargetProvider({ store: fakeStore() });

  test("search runs the reader's scoped name search", async () => {
    const reader = fakeReader({ systems: ["s1", "s3"] });
    expect(await provider.search({ query: " web ", limit: 10, reader })).toEqual([
      { id: "s3", name: "Web frontend" },
    ]);
    expect(reader.catalogCalls).toEqual([
      { proc: "listSystems", input: { query: "web", limit: 10 } },
    ]);
  });

  test("search yields nothing for a reader without the read rule", async () => {
    const reader = fakeReader({ systems: [], noSystems: true });
    expect(await provider.search({ query: "", limit: 5, reader })).toEqual([]);
  });

  test("describe names only readable ids", async () => {
    const reader = fakeReader({ systems: ["s1"] });
    expect(
      await provider.describe({ ids: ["s1", "s2", "nope"], reader }),
    ).toEqual([{ id: "s1", name: "Checkout API" }]);
  });

  test("resolveSystems keeps known ids and reports unknown ones", async () => {
    expect(
      await provider.resolveSystems({ ids: ["s1", "s1", "nope", "s2"] }),
    ).toEqual({ systemIds: ["s1", "s2"], unknownIds: ["nope"] });
  });

  test("containsSystem is a membership test", async () => {
    expect(await provider.containsSystem({ ids: ["s1", "s2"], systemId: "s2" })).toBe(true);
    expect(await provider.containsSystem({ ids: ["s1"], systemId: "s2" })).toBe(false);
  });

  test("assertReadable reports existing unreadable ids, not unknown ones", async () => {
    const reader = fakeReader({ systems: ["s1"] });
    expect(
      await provider.assertReadable({ ids: ["s1", "s2", "nope"], reader }),
    ).toEqual({ unreadableIds: ["s2"] });
  });

  test("filterReadable keeps the reader's readable subset in one read", async () => {
    const reader = fakeReader({ systems: ["s1", "s3"] });
    expect(
      await provider.filterReadable({ ids: ["s1", "s2", "s3"], reader }),
    ).toEqual(["s1", "s3"]);
    expect(reader.catalogCalls).toHaveLength(1);
    expect(await provider.filterReadable({ ids: [], reader })).toEqual([]);
  });
});

// ─── groups ──────────────────────────────────────────────────────────────

describe("groups target provider", () => {
  const provider = createGroupsTargetProvider({ store: fakeStore() });

  test("search and describe use the reader's group list", async () => {
    const reader = fakeReader({ systems: [] });
    expect(await provider.search({ query: "pay", limit: 5, reader })).toEqual([
      { id: "g_pay", name: "Payments" },
    ]);
    expect(await provider.describe({ ids: ["g_web", "nope"], reader })).toEqual([
      { id: "g_web", name: "Web" },
    ]);
  });

  test("a reader without the group rule sees no groups", async () => {
    const reader = fakeReader({ systems: [], noFacets: true });
    expect(await provider.search({ query: "", limit: 5, reader })).toEqual([]);
    expect(await provider.filterReadable({ ids: ["g_pay"], reader })).toEqual([]);
    expect(
      await provider.assertReadable({ ids: ["g_pay"], reader }),
    ).toEqual({ unreadableIds: ["g_pay"] });
  });

  test("resolveSystems returns the members of all groups", async () => {
    expect(
      await provider.resolveSystems({ ids: ["g_pay", "g_web", "nope"] }),
    ).toEqual({ systemIds: ["s1", "s2", "s3"], unknownIds: ["nope"] });
  });

  test("containsSystem checks membership", async () => {
    expect(await provider.containsSystem({ ids: ["g_pay"], systemId: "s2" })).toBe(true);
    expect(await provider.containsSystem({ ids: ["g_pay"], systemId: "s3" })).toBe(false);
  });

  test("a group with members the reader cannot read is not fully readable", async () => {
    const reader = fakeReader({ systems: ["s1", "s3"] });
    expect(
      await provider.assertReadable({ ids: ["g_pay", "g_web", "nope"], reader }),
    ).toEqual({ unreadableIds: ["g_pay"] });
    // At run time the group itself stays: hidden members are filtered by the
    // systems provider instead.
    expect(
      await provider.filterReadable({ ids: ["g_pay", "g_web"], reader }),
    ).toEqual(["g_pay", "g_web"]);
  });
});

// ─── environments ────────────────────────────────────────────────────────

describe("environments target provider", () => {
  const provider = createEnvironmentsTargetProvider({ store: fakeStore() });

  test("search and describe use the reader's environment list", async () => {
    expect(
      await provider.search({ query: "prod", limit: 5, reader: everything }),
    ).toEqual([{ id: "e_prod", name: "Production" }]);
    expect(
      await provider.describe({ ids: ["e_stage"], reader: everything }),
    ).toEqual([{ id: "e_stage", name: "Staging" }]);
  });

  test("resolveSystems returns the linked systems", async () => {
    expect(
      await provider.resolveSystems({ ids: ["e_prod", "e_stage", "nope"] }),
    ).toEqual({ systemIds: ["s1", "s3", "s2"], unknownIds: ["nope"] });
  });

  test("containsSystem checks the link", async () => {
    expect(await provider.containsSystem({ ids: ["e_prod"], systemId: "s3" })).toBe(true);
    expect(await provider.containsSystem({ ids: ["e_prod"], systemId: "s2" })).toBe(false);
    expect(await provider.containsSystem({ ids: [], systemId: "s2" })).toBe(false);
  });

  test("readability follows the environment read rule", async () => {
    const blind = fakeReader({ systems: [], noFacets: true });
    expect(
      await provider.assertReadable({ ids: ["e_prod", "nope"], reader: blind }),
    ).toEqual({ unreadableIds: ["e_prod"] });
    expect(
      await provider.assertReadable({ ids: ["e_prod"], reader: everything }),
    ).toEqual({ unreadableIds: [] });
    expect(
      await provider.filterReadable({ ids: ["e_prod", "e_stage"], reader: blind }),
    ).toEqual([]);
  });
});

// ─── teams ───────────────────────────────────────────────────────────────

describe("teams target provider", () => {
  const setup = () => {
    const authClient = fakeAuthClient();
    return {
      authClient,
      provider: createTeamsTargetProvider({ store: fakeStore(), authClient }),
    };
  };

  test("a team's systems: owner/editor grants, directly or via a group; viewer excluded", async () => {
    const { provider, authClient } = setup();
    const resolved = await provider.resolveSystems({
      ids: ["t_sre", "t_dev", "nope"],
    });
    expect([...resolved.systemIds].sort()).toEqual(["s3", "s4"]);
    expect(resolved.unknownIds).toEqual(["nope"]);
    expect(authClient.listObjectsForTeams).toHaveBeenCalledWith({
      objectType: catalogResourceTypes.system,
      teamIds: ["t_sre", "t_dev"],
      relations: ["owner", "editor"],
    });
    expect(authClient.listObjectsForTeams).toHaveBeenCalledWith({
      objectType: catalogResourceTypes.group,
      teamIds: ["t_sre", "t_dev"],
      relations: ["owner", "editor"],
    });
  });

  test("containsSystem: direct grant, group grant, viewer and none", async () => {
    const { provider } = setup();
    expect(await provider.containsSystem({ ids: ["t_sre"], systemId: "s4" })).toBe(true);
    expect(await provider.containsSystem({ ids: ["t_sre"], systemId: "s3" })).toBe(true);
    expect(await provider.containsSystem({ ids: ["t_sre"], systemId: "s5" })).toBe(false);
    expect(await provider.containsSystem({ ids: ["t_dev"], systemId: "s4" })).toBe(false);
  });

  test("search, describe and readability follow the teams the reader can see", async () => {
    const { provider } = setup();
    const member = fakeReader({ systems: [], teams: ["t_dev"] });
    expect(await provider.search({ query: "", limit: 10, reader: member })).toEqual([
      { id: "t_dev", name: "Dev" },
    ]);
    expect(await provider.search({ query: "sr", limit: 10, reader: everything })).toEqual([
      { id: "t_sre", name: "SRE" },
    ]);
    expect(
      await provider.describe({ ids: ["t_sre", "t_dev"], reader: member }),
    ).toEqual([{ id: "t_dev", name: "Dev" }]);
    expect(
      await provider.assertReadable({ ids: ["t_sre", "t_dev", "nope"], reader: member }),
    ).toEqual({ unreadableIds: ["t_sre"] });
    expect(
      await provider.filterReadable({ ids: ["t_sre", "t_dev"], reader: member }),
    ).toEqual(["t_dev"]);
  });
});
