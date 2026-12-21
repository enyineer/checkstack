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
import { maintenanceResourceTypes } from "@checkstack/maintenance-common";
import { createRouter } from "./router";
import { createMaintenanceHubContributor } from "./system-hub";

/**
 * Team-private maintenances never leak through the per-SYSTEM reads, end to
 * end through the REAL router and `autoAuthMiddleware`. The reads are gated
 * `parent` / `parentRecord` on `catalog.system`, which proves only that the
 * caller may read the SYSTEM; before this filter every reader of S1 (the
 * anonymous public endpoint included) received the private window in full.
 *
 * World: S1 is public with a team-1 Viewer. `mw-pub` and `mw-priv` are both on
 * S1; `mw-priv` is private to team-2.
 */

function maintenance(id: string) {
  return {
    id,
    title: `Window ${id}`,
    suppressNotifications: false,
    status: "scheduled" as const,
    systemIds: ["S1"],
    startAt: new Date("2026-01-02T00:00:00Z"),
    endAt: new Date("2026-01-02T02:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const READ_RULES = ["maintenance.maintenance.read", "catalog.system.read"];

function scenario() {
  const world = createInheritanceWorld({
    childType: maintenanceResourceTypes.maintenance,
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
  world.setLinks({ childId: "mw-pub", systemIds: ["S1"] });
  world.setLinks({ childId: "mw-priv", systemIds: ["S1"] });
  world.setChildTuples({
    childId: "mw-priv",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  const windows = [maintenance("mw-pub"), maintenance("mw-priv")];
  const getMaintenancesForSystem = mock(async (systemId: string) =>
    systemId === "S1" ? windows : [],
  );
  const getMaintenanceWindowsForRange = mock(
    async ({ systemIds }: { systemIds: string[] }) =>
      systemIds.includes("S1") ? { S1: windows } : {},
  );
  const router = createRouter({
    service: {
      getMaintenancesForSystem,
      getMaintenanceWindowsForRange,
    } as unknown as Parameters<
      typeof createRouter
    >[0]["service"],
    signalService: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    logger: createMockRpcContext().logger,
    cache: {
      wrapSystem: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
    entityHandle: {} as never,
  });
  const anonymous: RpcContext = {
    ...createMockRpcContext({ pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }) }),
    user: undefined,
    auth: {
      ...world.auth,
      getAnonymousAccessRules: async () => READ_RULES,
    },
  };
  const service: RpcContext = {
    ...createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
      user: { type: "service", pluginId: "status-page" },
    }),
    auth: world.auth,
  };
  return {
    world,
    router,
    getMaintenancesForSystem,
    callers: {
      globalReader: world.caller({
        userId: "gina",
        pluginId: "maintenance",
        rules: READ_RULES,
      }),
      member: world.caller({ userId: "member", pluginId: "maintenance" }),
      owner: world.caller({
        userId: "owner",
        pluginId: "maintenance",
        rules: READ_RULES,
      }),
      nobody: world.caller({ userId: "nobody", pluginId: "maintenance" }),
      anonymous,
      service,
    },
  };
}

type CallerName = keyof ReturnType<typeof scenario>["callers"];

async function single(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getMaintenancesForSystem,
    { systemId: "S1" },
    { context: callers[name] },
  );
  return out.map((m) => m.id).toSorted();
}

async function range(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getMaintenanceWindowsForRange,
    {
      systemIds: ["S1"],
      from: new Date("2000-01-01T00:00:00Z"),
      to: new Date("2100-01-01T00:00:00Z"),
    },
    { context: callers[name] },
  );
  return (out.maintenances.S1 ?? []).map((m) => m.id).toSorted();
}

async function bulk(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getBulkMaintenancesForSystems,
    { systemIds: ["S1"] },
    { context: callers[name] },
  );
  return (out.maintenances.S1 ?? []).map((m) => m.id).toSorted();
}

describe("per-system maintenance reads hide team-private maintenances", () => {
  for (const read of [single, bulk, range]) {
    const label =
      read === single
        ? "getMaintenancesForSystem"
        : read === bulk
          ? "getBulkMaintenancesForSystems"
          : "getMaintenanceWindowsForRange";

    it(`${label}: a global reader never sees a private maintenance`, async () => {
      expect(await read("globalReader")).toEqual(["mw-pub"]);
    });

    it(`${label}: an anonymous caller never sees a private maintenance`, async () => {
      expect(await read("anonymous")).toEqual(["mw-pub"]);
    });

    // A team role on the SYSTEM inherits read on its operational children,
    // private ones included: the same verdict `getMaintenance` gives per id.
    it(`${label}: a team member of the system reads via its inherited grant`, async () => {
      expect(await read("member")).toEqual(["mw-priv", "mw-pub"]);
    });

    it(`${label}: the owning team sees its private maintenance`, async () => {
      expect(await read("owner")).toEqual(["mw-priv", "mw-pub"]);
    });

    it(`${label}: a service caller is trusted`, async () => {
      expect(await read("service")).toEqual(["mw-priv", "mw-pub"]);
    });
  }

  it("a caller with neither a rule nor a role is refused", async () => {
    await expect(single("nobody")).rejects.toThrow();
    expect(await bulk("nobody").catch(() => [])).toEqual([]);
  });
});

describe("maintenance system hub contributor hides team-private maintenances", () => {
  it("readSituation lists only readable maintenances", async () => {
    const { world, getMaintenancesForSystem, callers } = scenario();
    const contributor = createMaintenanceHubContributor({
      db: {} as never,
      getMaintenancesForSystem,
    });
    const situation = await contributor.readSituation!({
      systemId: "S1",
      environmentId: null,
      user: callers.globalReader.user,
      auth: world.auth,
    });
    expect(JSON.stringify(situation)).not.toContain("mw-priv");
    expect(JSON.stringify(situation)).toContain("mw-pub");
  });
});
