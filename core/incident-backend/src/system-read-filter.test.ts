import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import {
  createInheritanceWorld,
  createMockRpcContext,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { incidentResourceTypes } from "@checkstack/incident-common";
import { createRouter } from "./router";
import { createIncidentHubContributor } from "./system-hub";

/**
 * Team-private incidents never leak through the per-SYSTEM reads, end to end
 * through the REAL router and `autoAuthMiddleware`. The reads are gated
 * `parent` / `parentRecord` on `catalog.system`, which proves only that the
 * caller may read the SYSTEM; before this filter every reader of S1 (the
 * anonymous public endpoint included) received the private incident in full.
 *
 * World: S1 is public with a team-1 Viewer. `inc-pub` and `inc-priv` are both
 * open on S1; `inc-priv` is private to team-2.
 */

function incident(id: string) {
  return {
    id,
    number: 1,
    reference: "INC-1",
    title: `Incident ${id}`,
    status: "investigating" as const,
    severity: "major" as const,
    suppressNotifications: false,
    healthOverride: null,
    systemIds: ["S1"],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const READ_RULES = ["incident.incident.read", "catalog.system.read"];

function scenario() {
  const world = createInheritanceWorld({
    childType: incidentResourceTypes.incident,
    kind: "operational",
  });
  world.setTeams({ userId: "member", teamIds: ["team-1"] });
  world.setTeams({ userId: "owner", teamIds: ["team-2"] });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setTeams({ userId: "nobody", teamIds: [] });
  world.setSystemTuples({
    systemId: "S1",
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  world.setLinks({ childId: "inc-pub", systemIds: ["S1"] });
  world.setLinks({ childId: "inc-priv", systemIds: ["S1"] });
  world.setChildTuples({
    childId: "inc-priv",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  const open = [incident("inc-pub"), incident("inc-priv")];
  const getIncidentsForSystem = mock(async (systemId: string) =>
    systemId === "S1" ? open : [],
  );
  const router = createRouter({
    service: { getIncidentsForSystem } as unknown as Parameters<
      typeof createRouter
    >[0]["service"],
    signalService: { broadcast: mock(async () => {}) } as never,
    eventBus: { emit: mock(async () => {}) } as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    logger: createMockRpcContext().logger,
    cache: {
      wrapSystem: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
  });
  const anonymous: RpcContext = {
    ...createMockRpcContext({ pluginMetadata: testPluginMetadata({ pluginId: "incident" }) }),
    user: undefined,
    auth: {
      ...world.auth,
      getAnonymousAccessRules: async () => READ_RULES,
    },
  };
  const service: RpcContext = {
    ...createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
      user: { type: "service", pluginId: "status-page" },
    }),
    auth: world.auth,
  };
  return {
    world,
    router,
    getIncidentsForSystem,
    callers: {
      globalReader: world.caller({
        userId: "gina",
        pluginId: "incident",
        rules: READ_RULES,
      }),
      member: world.caller({ userId: "member", pluginId: "incident" }),
      owner: world.caller({
        userId: "owner",
        pluginId: "incident",
        rules: READ_RULES,
      }),
      nobody: world.caller({ userId: "nobody", pluginId: "incident" }),
      anonymous,
      service,
    },
  };
}

type CallerName = keyof ReturnType<typeof scenario>["callers"];

async function single(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getIncidentsForSystem,
    { systemId: "S1" },
    { context: callers[name] },
  );
  return out.map((i) => i.id).toSorted();
}

async function bulk(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getBulkIncidentsForSystems,
    { systemIds: ["S1"] },
    { context: callers[name] },
  );
  return (out.incidents.S1 ?? []).map((i) => i.id).toSorted();
}

describe("per-system incident reads hide team-private incidents", () => {
  for (const read of [single, bulk]) {
    const label = read === single ? "getIncidentsForSystem" : "getBulkIncidentsForSystems";

    it(`${label}: a global reader never sees a private incident`, async () => {
      expect(await read("globalReader")).toEqual(["inc-pub"]);
    });

    it(`${label}: an anonymous caller never sees a private incident`, async () => {
      expect(await read("anonymous")).toEqual(["inc-pub"]);
    });

    // A team role on the SYSTEM inherits read on its operational children,
    // private ones included: the same verdict `getIncident` gives per id.
    it(`${label}: a team member of the system reads via its inherited grant`, async () => {
      expect(await read("member")).toEqual(["inc-priv", "inc-pub"]);
    });

    it(`${label}: the owning team sees its private incident`, async () => {
      expect(await read("owner")).toEqual(["inc-priv", "inc-pub"]);
    });

    it(`${label}: a service caller is trusted`, async () => {
      expect(await read("service")).toEqual(["inc-priv", "inc-pub"]);
    });
  }

  it("a caller with neither a rule nor a role is refused", async () => {
    await expect(single("nobody")).rejects.toThrow();
    expect(await bulk("nobody").catch(() => [])).toEqual([]);
  });
});

/** A db whose per-incident "last update" lookup finds nothing. */
const emptyChain = {
  from: () => emptyChain,
  where: () => emptyChain,
  groupBy: async () => [],
};
const emptyDb = { select: () => emptyChain };

describe("incident system hub contributor hides team-private incidents", () => {
  it("readSituation counts only readable incidents", async () => {
    const { world, getIncidentsForSystem, callers } = scenario();
    const contributor = createIncidentHubContributor({
      db: emptyDb as never,
      getIncidentsForSystem,
    });
    const situation = await contributor.readSituation!({
      systemId: "S1",
      environmentId: null,
      user: callers.globalReader.user,
      auth: world.auth,
    });
    expect(JSON.stringify(situation)).not.toContain("inc-priv");
    expect(JSON.stringify(situation)).toContain("inc-pub");
  });
});
