import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { dashboardsContract } from "./rpc-contract";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { dashboardsAccess } from "./access";
import { HOME_MAX_PINS, SetHomePinsInputSchema } from "./schemas";

function metaFor(name: keyof typeof dashboardsContract): ProcedureMetadata {
  const procedure = dashboardsContract[name] as unknown as Record<string, unknown>;
  const orpc = procedure["~orpc"] as { meta?: ProcedureMetadata } | undefined;
  if (!orpc?.meta) throw new Error(`${String(name)} has no meta`);
  return orpc.meta;
}

describe("dashboardsContract authorization wiring", () => {
  test("reads require the read rule", () => {
    for (const name of [
      "listDashboards",
      "listDashboardsForSystem",
      "getDashboard",
    ] as const) {
      expect(metaFor(name).access).toEqual([dashboardsAccess.dashboard.read]);
    }
  });

  test("writes require the manage rule", () => {
    for (const name of [
      "createDashboard",
      "updateDashboard",
      "deleteDashboard",
    ] as const) {
      expect(metaFor(name).access).toEqual([dashboardsAccess.dashboard.manage]);
    }
  });

  test("system list is scoped by the parent system", () => {
    expect(metaFor("listDashboardsForSystem").instanceAccess).toEqual({
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    });
  });

  test("create is parent-gated on the system with team ownership", () => {
    expect(metaFor("createDashboard").instanceAccess).toEqual({
      by: "create",
      teamIdParam: "teamId",
      idField: "id",
      parent: { type: catalogResourceTypes.system, idParam: "systemId" },
    });
  });

  test("per-instance procs authorize on the dashboard id", () => {
    for (const name of ["updateDashboard", "deleteDashboard"] as const) {
      expect(metaFor(name).instanceAccess).toEqual({ by: "id", idParam: "id" });
    }
  });

  test("handler-enforced reads document it", () => {
    for (const name of [
      "listDashboards",
      "listDashboardsForSystem",
      "getDashboard",
    ] as const) {
      expect(metaFor(name).accessNote?.summary.length).toBeGreaterThan(0);
    }
  });

  test("dashboard reads are handler-enforced by visibility", () => {
    // type-scoped: the global read rule OR a team grant opens it (a team viewer
    // without the global rule is not 403'd); visibility is decided per row.
    expect(metaFor("getDashboard").instanceAccess).toEqual({ by: "type" });
    expect(metaFor("listDashboards").instanceAccess).toEqual({ by: "type" });
    expect(metaFor("getPublishedDashboard").userType).toBe("public");
    // The published rule is checked in the handler (read-access.test.ts).
    expect(metaFor("getPublishedDashboard").access).toEqual([]);
    expect(metaFor("getPublishedDashboard").accessNote?.summary.length).toBeGreaterThan(0);
  });

  test("home pins: reading and pinning your own are personal state", () => {
    // Personal state: no rule, any signed-in user (userType "user").
    for (const name of ["getHomePins", "setMyHomePins", "resetMyHomePins"] as const) {
      expect(metaFor(name).access).toEqual([]);
      expect(metaFor(name).userType).toBe("user");
    }
    // You can only pin and see dashboards you can view (handler-enforced).
    expect(metaFor("setMyHomePins").accessNote?.summary.length).toBeGreaterThan(0);
    expect(metaFor("getHomePins").accessNote?.summary.length).toBeGreaterThan(0);
  });

  test("home pins: the default pins for everyone are a global-only manage setting", () => {
    expect(metaFor("setGlobalHomePins").access).toEqual([dashboardsAccess.home]);
    expect(metaFor("setGlobalHomePins").instanceAccess).toEqual({ by: "global" });
  });

  test("home pins: the pin list is bounded and replaces the whole list", () => {
    const input = SetHomePinsInputSchema;
    expect(input.safeParse({ dashboardIds: [] }).success).toBe(true);
    expect(
      input.safeParse({ dashboardIds: Array.from({ length: HOME_MAX_PINS + 1 }, (_, i) => `d${i}`) }).success,
    ).toBe(false);
  });
});
