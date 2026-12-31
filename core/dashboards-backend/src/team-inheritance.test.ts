import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  PRIVATE_MARKER,
  teamRole,
  type InheritanceWorld,
} from "@checkstack/test-utils-backend";
import { dashboardsResourceTypes } from "@checkstack/dashboards-common";
import { createRouter } from "./router";
import { DashboardService } from "./service";

/**
 * Team access inheritance for system dashboards, end to end through the REAL
 * router and `autoAuthMiddleware`, over the shared decision engine.
 *
 * Edge under test: dashboards.dashboard -> catalog.system, `configuration` (one
 * system per dashboard). Reading needs a role on the system, changing the
 * dashboard needs the Editor role on it, and a dashboard of a private system is
 * hidden from global readers without a team role.
 */

type Dash = ReturnType<typeof dashboard>;

function dashboard({
  id,
  systemId,
  visibility = "authenticated",
}: {
  id: string;
  systemId: string | null;
  visibility?: "team" | "authenticated" | "roles" | "public";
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

function build({ world }: { world: InheritanceWorld }) {
  const store = new Map<string, Dash>();
  const service: DashboardService = {
    list: mock(async () => [...store.values()]),
    listForSystem: mock(async ({ systemId }: { systemId: string }) =>
      [...store.values()].filter((d) => d.systemId === systemId),
    ),
    get: mock(async ({ id }: { id: string }) => store.get(id)),
    getMany: mock(async ({ ids }: { ids: string[] }) =>
      ids.flatMap((id) => store.get(id) ?? []),
    ),
    create: mock(async ({ input }: { input: { systemId?: string; title: string } }) => {
      const created = dashboard({
        id: `new-${store.size}`,
        systemId: input.systemId ?? null,
      });
      store.set(created.id, created);
      if (created.systemId) {
        world.setLinks({ childId: created.id, systemIds: [created.systemId] });
      }
      return created;
    }),
    update: mock(async ({ input }: { input: { id: string } }) => store.get(input.id)),
    delete: mock(async ({ id }: { id: string }) => store.delete(id)),
    // No database here: the "transaction" runs against the fake itself.
    inTransaction: async ({
      run,
    }: {
      run: (args: { tx: unknown; store: unknown }) => Promise<unknown>;
    }) => run({ tx: { execute: async () => undefined }, store: service }),
  } as unknown as DashboardService;
  return { router: createRouter({ service }), store };
}

function scenario() {
  const world = createInheritanceWorld({
    childType: dashboardsResourceTypes.dashboard,
    kind: "configuration",
  });
  world.setTeams({ userId: "viv", teamIds: ["team-v"] }); // Viewer on S1
  world.setTeams({ userId: "erin", teamIds: ["team-e"] }); // Editor on S1
  world.setTeams({ userId: "gina", teamIds: [] }); // global reader, no team
  world.setSystemTuples({
    systemId: "S1",
    tuples: [
      teamRole({ teamId: "team-v", role: "viewer" }),
      teamRole({ teamId: "team-e", role: "editor" }),
    ],
  });
  world.setSystemTuples({ systemId: "S2", tuples: [] });
  const ctx = build({ world });
  for (const d of [
    dashboard({ id: "d1", systemId: "S1", visibility: "team" }),
    dashboard({ id: "d2", systemId: "S2" }),
  ]) {
    ctx.store.set(d.id, d);
    world.setLinks({ childId: d.id, systemIds: [d.systemId!] });
  }
  return { world, ...ctx };
}

describe("a team Viewer reads the dashboards of their system", () => {
  it("opens a team-only dashboard of the system without a dashboard grant", async () => {
    const { world, router } = scenario();
    const out = await call(router.getDashboard, { id: "d1" }, {
      context: world.caller({ userId: "viv", pluginId: "dashboards" }),
    });
    expect(out?.id).toBe("d1");
  });

  it("does not see a dashboard of a system it has no role on", async () => {
    const { world, router } = scenario();
    const out = await call(router.getDashboard, { id: "d2" }, {
      context: world.caller({ userId: "viv", pluginId: "dashboards" }),
    });
    expect(out).toBeNull();
  });

  it("lists exactly the dashboards of its systems", async () => {
    const { world, router } = scenario();
    const out = await call(router.listDashboards, {}, {
      context: world.caller({ userId: "viv", pluginId: "dashboards" }),
    });
    expect(out.dashboards.map((d) => d.id)).toEqual(["d1"]);
  });

  it("cannot edit or delete", async () => {
    const { world, router } = scenario();
    const context = world.caller({ userId: "viv", pluginId: "dashboards" });
    await expect(
      call(router.updateDashboard, { id: "d1", title: "x" } as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.deleteDashboard, { id: "d1" }, { context }),
    ).rejects.toThrow();
  });
});

describe("a team Editor on the system builds its dashboards", () => {
  it("creates a dashboard for the system with no owning team", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.createDashboard,
      { title: "New", systemId: "S1", panels: [] } as never,
      { context: world.caller({ userId: "erin", pluginId: "dashboards" }) },
    );
    expect(out.systemId).toBe("S1");
  });

  it("cannot create one for a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.createDashboard,
        { title: "New", systemId: "S2", panels: [] } as never,
        { context: world.caller({ userId: "erin", pluginId: "dashboards" }) },
      ),
    ).rejects.toThrow();
  });

  it("edits and deletes a dashboard someone else created", async () => {
    const { world, router, store } = scenario();
    const context = world.caller({ userId: "erin", pluginId: "dashboards" });
    const out = await call(
      router.updateDashboard,
      { id: "d1", title: "renamed" } as never,
      { context },
    );
    expect(out.id).toBe("d1");
    const del = await call(router.deleteDashboard, { id: "d1" }, { context });
    expect(del.success).toBe(true);
    expect(store.has("d1")).toBe(false);
  });

  it("cannot edit a dashboard of another system", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.updateDashboard, { id: "d2", title: "x" } as never, {
        context: world.caller({ userId: "erin", pluginId: "dashboards" }),
      }),
    ).rejects.toThrow();
  });
});

describe("private systems hide their dashboards", () => {
  const readerRules = ["dashboards.dashboard.read", "catalog.system.read"];

  it("a global reader without a team role does not see the dashboards of a private system", async () => {
    const { world, router } = scenario();
    world.setSystemTuples({
      systemId: "S2",
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-p", role: "viewer" })],
    });
    const context = world.caller({
      userId: "gina",
      pluginId: "dashboards",
      rules: readerRules,
    });
    const list = await call(router.listDashboards, {}, { context });
    // d1 is team-only; d2 hangs off the private S2.
    expect(list.dashboards.map((d) => d.id)).toEqual([]);
    expect(await call(router.getDashboard, { id: "d2" }, { context })).toBeNull();
    const forSystem = await call(
      router.listDashboardsForSystem,
      { systemId: "S2" },
      { context },
    ).catch(() => ({ dashboards: [] }));
    expect(forSystem.dashboards).toEqual([]);
  });

  it("the private system's team still reads the dashboards", async () => {
    const { world, router } = scenario();
    world.setSystemTuples({
      systemId: "S2",
      tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-p", role: "viewer" })],
    });
    world.setTeams({ userId: "pat", teamIds: ["team-p"] });
    const out = await call(router.getDashboard, { id: "d2" }, {
      context: world.caller({ userId: "pat", pluginId: "dashboards" }),
    });
    expect(out?.id).toBe("d2");
  });

  it("a global reader still sees the dashboards of public systems", async () => {
    const { world, router } = scenario();
    const list = await call(router.listDashboards, {}, {
      context: world.caller({
        userId: "gina",
        pluginId: "dashboards",
        rules: readerRules,
      }),
    });
    expect(list.dashboards.map((d) => d.id)).toEqual(["d2"]);
  });
});

describe("the inheritance queries and link announcements", () => {
  it("parentsOf and childrenOf are one set-based query each", async () => {
    let selects = 0;
    const rows = [
      { id: "a", systemId: "S1" },
      { id: "b", systemId: null },
      { id: "c", systemId: "S1" },
    ];
    const db = {
      select: () => ({
        from: () => ({
          where: () => {
            selects += 1;
            return Promise.resolve(rows);
          },
        }),
      }),
    };
    const service = new DashboardService(db as never);
    const parents = await service.listSystemIdsByDashboard(["a", "b", "c"]);
    expect(parents.get("a")).toEqual(["S1"]);
    // A global dashboard inherits nothing.
    expect(parents.has("b")).toBe(false);
    const children = await service.listDashboardIdsBySystems(["S1"]);
    expect(children.get("S1")).toEqual(["a", "c"]);
    expect(selects).toBe(2);
  });

  it("announces a link change after create, delete and a system's removal", async () => {
    const onLinksChanged = mock(async () => {});
    const db = {
      insert: () => ({
        values: () => ({
          returning: () =>
            Promise.resolve([
              {
                ...dashboard({ id: "n", systemId: "S1" }),
                settings: {},
              },
            ]),
        }),
      }),
      delete: () => ({
        where: () => ({ returning: () => Promise.resolve([{ id: "n" }]) }),
      }),
    };
    const service = new DashboardService(db as never, { onLinksChanged });
    await service.create({
      input: { title: "t", systemId: "S1", panels: [] } as never,
      createdBy: null,
    });
    await service.delete({ id: "n" });
    await service.deleteForSystem({ systemId: "S1" });
    expect(onLinksChanged).toHaveBeenCalledTimes(3);
  });

  it("a failing announcement never fails the write", async () => {
    const db = {
      delete: () => ({
        where: () => ({ returning: () => Promise.resolve([{ id: "n" }]) }),
      }),
    };
    const service = new DashboardService(db as never, {
      onLinksChanged: async () => {
        throw new Error("cache down");
      },
    });
    expect(await service.delete({ id: "n" })).toBe(true);
  });
});
