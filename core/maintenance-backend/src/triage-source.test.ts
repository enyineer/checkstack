import { describe, expect, mock, test } from "bun:test";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend";
import {
  createMaintenanceTaskSource,
  createMaintenanceTriageSource,
  deriveMaintenanceSoonTasks,
  deriveMaintenanceTriageDrafts,
} from "./triage-source";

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
      kind: "maintenance",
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
    expect(source.kind).toBe("maintenance");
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
      kind: "maintenance_soon",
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
      }: {
        userId: string;
        systemIds: string[];
        action: "read" | "manage";
      }) =>
        userId === "u" && action === "manage"
          ? systemIds.filter((id) => id === "m-2")
          : [],
    ),
  };
  const source = createMaintenanceTaskSource({
    service,
    resolver,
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
