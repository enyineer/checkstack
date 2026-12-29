import { describe, expect, mock, test } from "bun:test";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  createGuestPrincipal,
  type SystemAccessResolver,
} from "@checkstack/triage-backend-api";
import {
  createMaintenanceTaskSource,
  createMaintenanceTriageSource,
  deriveMaintenanceSoonTasks,
  deriveUpcomingMaintenanceTasks,
  deriveMaintenanceTriageDrafts,
} from "./triage-source";

/** Everybody may read every window, except the ones in `hidden`. */
const authHiding = (...hidden: string[]) => {
  const visible = async ({ objectIds }: { objectIds: string[] }) =>
    objectIds.filter((id) => !hidden.includes(id));
  return {
    getAnonymousAccessRules: async () => ["maintenance.maintenance.read"],
    filterPublicObjectIds: visible,
    listAccessibleObjectIds: visible,
  };
};

const NOW = new Date("2026-06-01T12:00:00.000Z");

const maintenance = (
  overrides: Partial<MaintenanceWithSystems>,
): MaintenanceWithSystems =>
  ({
    id: "m-1",
    title: "DB upgrade",
    description: undefined,
    status: "in_progress",
    startAt: new Date("2026-06-01T11:00:00.000Z"),
    endAt: new Date("2026-06-01T13:00:00.000Z"),
    createdAt: new Date("2026-05-01T00:00:00.000Z"),
    updatedAt: new Date("2026-05-01T00:00:00.000Z"),
    systemIds: ["sys-1"],
    ...overrides,
  }) as MaintenanceWithSystems;

describe("deriveMaintenanceTriageDrafts", () => {
  test("one info issue per active window, keyed and gated on the window", () => {
    const drafts = deriveMaintenanceTriageDrafts({
      maintenancesBySystem: {
        "sys-1": [maintenance({}), maintenance({ id: "m-2", status: "scheduled" })],
      },
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      systemId: "sys-1",
      dedupeKey: "m-1",
      gateResourceId: "m-1",
      kind: "maintenance.maintenance",
      severity: "info",
      status: "maintenance",
      title: "DB upgrade",
      since: "2026-06-01T11:00:00.000Z",
    });
  });

  test("the source reads active windows globally", async () => {
    const source = createMaintenanceTriageSource({
      service: {
        getActiveMaintenancesBySystem: async () => ({ s: [maintenance({})] }),
      },
    });
    expect(source.kinds[0].id).toBe("maintenance.maintenance");
    expect(await source.readAll()).toHaveLength(1);
  });
});

describe("deriveMaintenanceSoonTasks", () => {
  test("scheduled windows starting within 24 h, soonest first, in scope", () => {
    const tasks = deriveMaintenanceSoonTasks({
      maintenances: [
        maintenance({
          id: "later",
          status: "scheduled",
          startAt: new Date("2026-06-02T06:00:00.000Z"),
        }),
        maintenance({
          id: "soon",
          status: "scheduled",
          startAt: new Date("2026-06-01T13:00:00.000Z"),
          systemIds: ["sys-2", "sys-1"],
        }),
        maintenance({
          id: "far",
          status: "scheduled",
          startAt: new Date("2026-06-05T00:00:00.000Z"),
        }),
        maintenance({ id: "running" }),
      ],
      systemIds: ["sys-1"],
      now: NOW,
    });
    expect(tasks.map((t) => [t.localId, t.systemId])).toEqual([
      ["soon", "sys-1"],
      ["later", "sys-1"],
    ]);
    expect(tasks[0]).toMatchObject({
      kind: "maintenance.soon",
      dueAt: "2026-06-01T13:00:00.000Z",
      detail: "Affects 2 systems",
    });
  });
});

describe("createMaintenanceTaskSource (handler-enforced authz)", () => {
  const service = {
    listMaintenances: async () => [
      maintenance({
        status: "scheduled",
        startAt: new Date("2026-06-01T13:00:00.000Z"),
      }),
      maintenance({
        id: "m-2",
        status: "scheduled",
        startAt: new Date("2026-06-01T14:00:00.000Z"),
      }),
    ],
  };
  // Only user "u" holds a team MANAGE grant, on m-2.
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: mock(
      async ({
        userId,
        systemIds,
        action,
        hasGlobalAccess,
      }: {
        userId: string;
        systemIds: string[];
        action: "read" | "operate" | "manage";
        hasGlobalAccess: boolean;
      }) =>
        hasGlobalAccess
          ? systemIds
          : userId === "u" && action === "manage"
          ? systemIds.filter((id) => id === "m-2")
          : [],
    ),
  };
  const source = createMaintenanceTaskSource({
    service,
    resolver,
    auth: authHiding(),
    now: () => NOW,
  });

  test("a global maintenance manager sees every window", async () => {
    const result = await source.readForPrincipal({
      principal: {
        type: "user",
        id: "x",
        accessRules: ["maintenance.maintenance.manage"],
      },
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.localId)).toEqual(["m-1", "m-2"]);
  });

  test("a team manager sees only windows their team manages", async () => {
    const result = await source.readForPrincipal({
      principal: { type: "user", id: "u", accessRules: [] },
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.localId)).toEqual(["m-2"]);
  });

  test("a reader without a manage grant sees nothing", async () => {
    const result = await source.readForPrincipal({
      principal: {
        type: "user",
        id: "r",
        accessRules: ["maintenance.maintenance.read"],
      },
      systemIds: null,
    });
    expect(result).toEqual({ accessible: false, tasks: [] });
  });
});

describe("upcoming maintenance for readers", () => {
  const windows = [
    maintenance({
      id: "w-1",
      title: "Soon",
      status: "scheduled",
      startAt: new Date("2026-06-01T13:00:00.000Z"),
      systemIds: ["sys-1"],
    }),
    maintenance({
      id: "w-2",
      title: "Next week",
      status: "scheduled",
      startAt: new Date("2026-06-05T00:00:00.000Z"),
      systemIds: ["sys-1", "sys-2"],
    }),
    maintenance({
      id: "w-3",
      title: "Hidden system",
      status: "scheduled",
      startAt: new Date("2026-06-03T00:00:00.000Z"),
      systemIds: ["sys-9"],
    }),
    maintenance({
      id: "w-4",
      title: "Too far",
      status: "scheduled",
      startAt: new Date("2026-06-20T00:00:00.000Z"),
      systemIds: ["sys-1"],
    }),
  ];

  test("derives readable windows within 7 days, soonest first, minus excluded", () => {
    const tasks = deriveUpcomingMaintenanceTasks({
      maintenances: windows,
      systemIds: null,
      readableSystemIds: new Set(["sys-1", "sys-2"]),
      excludeIds: new Set(["w-1"]),
      now: NOW,
    });
    expect(tasks.map((t) => [t.localId, t.kind, t.detail])).toEqual([
      ["upcoming:w-2", "maintenance.upcoming", "Affects 2 systems"],
    ]);
  });

  test("honors the Home scope and environment (systemIds)", () => {
    const tasks = deriveUpcomingMaintenanceTasks({
      maintenances: windows,
      systemIds: ["sys-2"],
      readableSystemIds: new Set(["sys-1", "sys-2"]),
      excludeIds: new Set(),
      now: NOW,
    });
    expect(tasks.map((t) => t.localId)).toEqual(["upcoming:w-2"]);
    expect(tasks[0].detail).toBe("Affects 1 system");
    expect(tasks[0].systemId).toBe("sys-2");
  });

  test("the source shows readers upcoming windows and managers the soon task once", async () => {
    const resolver: SystemAccessResolver = {
      accessibleSystemIds: async ({ systemIds, action, hasGlobalAccess }) =>
        hasGlobalAccess || action === "read" ? systemIds.filter((id) => id !== "sys-9") : [],
    };
    const source = createMaintenanceTaskSource({
      service: { listMaintenances: async () => windows },
      resolver,
      auth: authHiding(),
      now: () => NOW,
    });
    const reader = await source.readForPrincipal({
      principal: { type: "user", id: "r", accessRules: [] },
      systemIds: null,
    });
    expect(reader.accessible).toBe(true);
    expect(reader.tasks.map((t) => t.localId)).toEqual([
      "upcoming:w-1",
      "upcoming:w-2",
    ]);
    const manager = await source.readForPrincipal({
      principal: {
        type: "user",
        id: "m",
        accessRules: ["maintenance.maintenance.manage"],
      },
      systemIds: null,
    });
    expect(manager.tasks.map((t) => t.localId)).toEqual([
      "w-1",
      "upcoming:w-2",
    ]);
  });

  test("leaves out a window the caller may not read, on a system they may", async () => {
    const source = createMaintenanceTaskSource({
      service: { listMaintenances: async () => windows },
      resolver: { accessibleSystemIds: async ({ systemIds }) => systemIds },
      auth: authHiding("w-1"),
      now: () => NOW,
    });
    const idsFor = async (
      principal: Parameters<typeof source.readForPrincipal>[0]["principal"],
    ) =>
      (await source.readForPrincipal({ principal, systemIds: null })).tasks.map(
        (t) => t.localId,
      );
    const rules = ["catalog.system.read", "maintenance.maintenance.manage"];
    expect(await idsFor({ type: "user", id: "r", accessRules: rules })).toEqual([
      "upcoming:w-3",
      "upcoming:w-2",
    ]);
    expect(await idsFor(createGuestPrincipal({ accessRules: ["catalog.system.read"] }))).toEqual([
      "upcoming:w-3",
      "upcoming:w-2",
    ]);
    // A token of a user whose teams see the windows, without maintenance access.
    expect(
      await idsFor({
        type: "user",
        id: "r",
        accessRules: ["catalog.system.read"],
        credential: {
          kind: "oauth-token",
          scopes: [],
          grantedRules: ["catalog.system.read"],
          maxEffect: "read",
        },
      }),
    ).toEqual([]);
  });
});
