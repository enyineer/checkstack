import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { dashboardsContract } from "./rpc-contract";
import { dashboardsAccess } from "./access";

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
      parentScope: { resourceType: "catalog.system", action: "read", idParam: "systemId" },
    });
  });

  test("create is parent-gated on the system with team ownership", () => {
    expect(metaFor("createDashboard").instanceAccess).toEqual({
      create: {
        teamIdParam: "teamId",
        idField: "id",
        parent: { resourceType: "catalog.system", idParam: "systemId" },
      },
    });
  });

  test("per-instance procs authorize on the dashboard id", () => {
    for (const name of ["updateDashboard", "deleteDashboard"] as const) {
      expect(metaFor(name).instanceAccess).toEqual({ idParam: "id" });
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
    expect(metaFor("getDashboard").instanceAccess).toEqual({ global: true });
    expect(metaFor("getPublishedDashboard").userType).toBe("public");
    expect(metaFor("getPublishedDashboard").access).toEqual([dashboardsAccess.published]);
    expect(metaFor("getPublishedDashboard").accessNote?.summary.length).toBeGreaterThan(0);
  });

  test("home: reading and picking your own home need only the read rule", () => {
    for (const name of [
      "getHomeDashboard",
      "setMyHomeDashboard",
      "resetMyHomeDashboard",
    ] as const) {
      expect(metaFor(name).access).toEqual([dashboardsAccess.dashboard.read]);
    }
    // You can only pin a dashboard you can view (handler-enforced).
    expect(metaFor("setMyHomeDashboard").accessNote?.summary.length).toBeGreaterThan(0);
    expect(metaFor("getHomeDashboard").accessNote?.summary.length).toBeGreaterThan(0);
  });

  test("home: the organization-wide home is a global-only manage setting", () => {
    expect(metaFor("setGlobalHomeDashboard").access).toEqual([
      dashboardsAccess.dashboard.manage,
    ]);
    expect(metaFor("setGlobalHomeDashboard").instanceAccess).toEqual({ global: true });
  });
});
