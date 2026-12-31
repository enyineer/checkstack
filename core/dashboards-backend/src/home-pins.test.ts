import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  teamRole,
  type InheritanceWorld,
} from "@checkstack/test-utils-backend";
import { dashboardsResourceTypes } from "@checkstack/dashboards-common";
import { createRouter } from "./router";
import {
  GLOBAL_HOME_SCOPE,
  userHomeScope,
  type DashboardService,
  type StoredHomePins,
} from "./service";

/**
 * Home pins end to end through the REAL router and `autoAuthMiddleware`, over
 * the shared decision engine, for each kind of caller: a global reader, a team
 * viewer without a global rule, a signed-in user with no access, a holder of
 * the home rule, and a non-user (application). The in-memory service mirrors
 * `DashboardService`'s pin storage (one list per scope + the own-list marker).
 */

function dashboard({
  id,
  systemId,
  visibility = "authenticated",
}: {
  id: string;
  systemId: string | null;
  visibility?: "team" | "authenticated";
}) {
  return {
    id,
    systemId,
    title: `Dashboard ${id}`,
    description: null,
    tags: [] as string[],
    panels: [],
    visibility,
    visibleRoleIds: [] as string[],
    settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
    createdBy: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}
type Dash = ReturnType<typeof dashboard>;

const READ = "dashboards.dashboard.read";
const HOME = "dashboards.home.manage";

function scenario() {
  const world: InheritanceWorld = createInheritanceWorld({
    childType: dashboardsResourceTypes.dashboard,
    kind: "configuration",
  });
  world.setTeams({ userId: "viv", teamIds: ["team-v"] });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setTeams({ userId: "nora", teamIds: [] });
  world.setTeams({ userId: "ada", teamIds: [] });
  world.setSystemTuples({
    systemId: "S1",
    tuples: [teamRole({ teamId: "team-v", role: "viewer" })],
  });
  world.setSystemTuples({ systemId: "S2", tuples: [] });

  const store = new Map<string, Dash>();
  for (const d of [
    dashboard({ id: "team-only", systemId: "S1", visibility: "team" }),
    dashboard({ id: "shared", systemId: "S2" }),
    dashboard({ id: "global", systemId: null }),
  ]) {
    store.set(d.id, d);
    if (d.systemId) world.setLinks({ childId: d.id, systemIds: [d.systemId] });
  }

  const pins = new Map<string, string[]>();
  const ownLists = new Set<string>();
  const service = {
    getMany: async ({ ids }: { ids: string[] }) => ids.flatMap((id) => store.get(id) ?? []),
    getHomePins: async ({ userId }: { userId: string | null }): Promise<StoredHomePins> => {
      const scope = userId ? userHomeScope(userId) : null;
      return {
        userList: scope && ownLists.has(scope) ? (pins.get(scope) ?? []) : null,
        globalIds: pins.get(GLOBAL_HOME_SCOPE) ?? [],
      };
    },
    setHomePins: async ({ scope, dashboardIds }: { scope: string; dashboardIds: string[] }) => {
      const missingIds = dashboardIds.filter((id) => !store.has(id));
      if (missingIds.length > 0) return { missingIds };
      pins.set(scope, [...dashboardIds]);
      if (scope !== GLOBAL_HOME_SCOPE) ownLists.add(scope);
      return { missingIds: [] };
    },
    resetHomePins: async ({ scope }: { scope: string }) => {
      pins.delete(scope);
      ownLists.delete(scope);
    },
  } as unknown as DashboardService;

  const router = createRouter({ service });
  const as = ({ userId, rules = [] }: { userId: string; rules?: string[] }) =>
    world.caller({ userId, rules, pluginId: "dashboards" });
  return { router, as, pins, ownLists, world };
}

describe("getHomePins", () => {
  it("shows no dashboard by default", async () => {
    const { router, as } = scenario();
    const out = await call(router.getHomePins, undefined, {
      context: as({ userId: "gina", rules: [READ] }),
    });
    expect(out).toEqual({ source: "none", dashboards: [], globalDashboards: [] });
  });

  it("shows the default pins to a user without their own, skipping ones they cannot open", async () => {
    const { router, as, pins } = scenario();
    pins.set(GLOBAL_HOME_SCOPE, ["team-only", "shared"]);
    const gina = await call(router.getHomePins, undefined, {
      context: as({ userId: "gina", rules: [READ] }),
    });
    expect(gina.source).toBe("global");
    expect(gina.dashboards.map((d) => d.id)).toEqual(["shared"]);
    // The team viewer only reads its system's dashboard.
    const viv = await call(router.getHomePins, undefined, { context: as({ userId: "viv" }) });
    expect(viv.source).toBe("global");
    expect(viv.dashboards.map((d) => d.id)).toEqual(["team-only"]);
  });

  it("an empty own list wins over the default pins", async () => {
    const { router, as, pins, ownLists } = scenario();
    pins.set(GLOBAL_HOME_SCOPE, ["shared"]);
    ownLists.add(userHomeScope("gina"));
    const out = await call(router.getHomePins, undefined, {
      context: as({ userId: "gina", rules: [READ] }),
    });
    expect(out.source).toBe("user");
    expect(out.dashboards).toEqual([]);
    expect(out.globalDashboards.map((d) => d.id)).toEqual(["shared"]);
  });
});

describe("setMyHomePins", () => {
  it("a global reader pins readable dashboards, in order", async () => {
    const { router, as, pins, ownLists } = scenario();
    const context = as({ userId: "gina", rules: [READ] });
    await call(router.setMyHomePins, { dashboardIds: ["global", "shared"] }, { context });
    expect(pins.get(userHomeScope("gina"))).toEqual(["global", "shared"]);
    expect(ownLists.has(userHomeScope("gina"))).toBe(true);
    const out = await call(router.getHomePins, undefined, { context });
    expect(out.dashboards.map((d) => d.id)).toEqual(["global", "shared"]);
  });

  it("a team viewer without a global rule pins its system's dashboard", async () => {
    const { router, as, pins } = scenario();
    await call(router.setMyHomePins, { dashboardIds: ["team-only"] }, {
      context: as({ userId: "viv" }),
    });
    expect(pins.get(userHomeScope("viv"))).toEqual(["team-only"]);
  });

  it("rejects the whole list, naming every dashboard the caller cannot open", async () => {
    const { router, as, pins } = scenario();
    const attempt = call(
      router.setMyHomePins,
      { dashboardIds: ["shared", "team-only", "missing"] },
      { context: as({ userId: "gina", rules: [READ] }) },
    );
    await expect(attempt).rejects.toThrow(/do not exist or you cannot open them/);
    expect(pins.has(userHomeScope("gina"))).toBe(false);
  });

  it("a signed-in user without any access can only make an empty list", async () => {
    const { router, as, pins } = scenario();
    const context = as({ userId: "nora" });
    await expect(
      call(router.setMyHomePins, { dashboardIds: ["shared"] }, { context }),
    ).rejects.toThrow();
    await call(router.setMyHomePins, { dashboardIds: [] }, { context });
    expect(pins.get(userHomeScope("nora"))).toEqual([]);
  });

  it("is refused for a non-user caller", async () => {
    const { router, as } = scenario();
    const base = as({ userId: "app", rules: [READ] });
    const context = {
      ...base,
      user: { type: "application" as const, id: "app", name: "App", accessRules: [READ] },
    };
    await expect(
      call(router.setMyHomePins, { dashboardIds: [] }, { context }),
    ).rejects.toThrow();
  });
});

describe("resetMyHomePins", () => {
  it("drops the own list, so Home follows the default pins again", async () => {
    const { router, as, pins } = scenario();
    pins.set(GLOBAL_HOME_SCOPE, ["shared"]);
    const context = as({ userId: "gina", rules: [READ] });
    await call(router.setMyHomePins, { dashboardIds: [] }, { context });
    expect((await call(router.getHomePins, undefined, { context })).source).toBe("user");
    await call(router.resetMyHomePins, undefined, { context });
    const out = await call(router.getHomePins, undefined, { context });
    expect(out.source).toBe("global");
    expect(out.dashboards.map((d) => d.id)).toEqual(["shared"]);
  });
});

describe("setGlobalHomePins", () => {
  it("needs the home rule: a reader or a team viewer is refused", async () => {
    const { router, as, pins } = scenario();
    for (const context of [as({ userId: "gina", rules: [READ] }), as({ userId: "viv" })]) {
      await expect(
        call(router.setGlobalHomePins, { dashboardIds: ["shared"] }, { context }),
      ).rejects.toThrow();
    }
    expect(pins.has(GLOBAL_HOME_SCOPE)).toBe(false);
  });

  it("the home rule holder sets the default pins for everyone", async () => {
    const { router, as, pins, ownLists } = scenario();
    await call(router.setGlobalHomePins, { dashboardIds: ["global", "shared"] }, {
      context: as({ userId: "ada", rules: [READ, HOME] }),
    });
    expect(pins.get(GLOBAL_HOME_SCOPE)).toEqual(["global", "shared"]);
    // The default list is not a user's own list.
    expect(ownLists.size).toBe(0);
  });

  it("the home rule holder cannot pin a dashboard they cannot open", async () => {
    const { router, as } = scenario();
    await expect(
      call(router.setGlobalHomePins, { dashboardIds: ["team-only"] }, {
        context: as({ userId: "ada", rules: [READ, HOME] }),
      }),
    ).rejects.toThrow(/do not exist or you cannot open them/);
  });
});
