import { describe, expect, it } from "bun:test";
import {
  evaluateGate,
  type GatePrincipal,
  NO_TEAM_GRANTS,
  teamGrantTypes,
} from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckAccess, healthCheckContract, healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { createHealthCheckGate } from "./create-gate";

const base: GatePrincipal = {
  isAuthenticated: true,
  accessRules: [],
  isInAnyTeam: true,
  managesAnyTeam: false,
  teamGrants: NO_TEAM_GRANTS,
};

describe("createHealthCheckGate", () => {
  // Regression (final UX critique H8): a team that manages a system could save
  // a new check (createAndAssign) but the list never offered "Create check".
  it("admits a team that manages a system (createAndAssign is parent-gated)", () => {
    const teamOnSystem = { ...base, teamGrants: teamGrantTypes({ manage: [catalogResourceTypes.system], create: [catalogResourceTypes.system] }) };
    expect(evaluateGate({ gate: createHealthCheckGate, principal: teamOnSystem })).toBe(true);
    // createConfiguration alone would have hidden it.
    expect(
      evaluateGate({ gate: { procedure: healthCheckContract.createConfiguration }, principal: teamOnSystem }),
    ).toBe(false);
  });

  it("admits a health-check creator and a global rule holder", () => {
    expect(
      evaluateGate({
        gate: createHealthCheckGate,
        principal: { ...base, teamGrants: teamGrantTypes({ manage: [healthCheckResourceTypes.configuration], create: [healthCheckResourceTypes.configuration] }) },
      }),
    ).toBe(true);
    expect(
      evaluateGate({
        gate: createHealthCheckGate,
        principal: { ...base, accessRules: [healthCheckAccess.configuration.manage.qualifiedId] },
      }),
    ).toBe(true);
  });

  it("refuses a member with no grant", () => {
    expect(evaluateGate({ gate: createHealthCheckGate, principal: base })).toBe(false);
  });
});

/**
 * Guard: no "create a health check" entry point is gated on
 * `createConfiguration` ALONE (the H8 bug class). Use `createHealthCheckGate`.
 */
describe("create entry points use createHealthCheckGate", () => {
  const ALONE = /\{\s*procedure:\s*(?:healthCheckContract|HealthCheckApi\.contract)\.createConfiguration\s*\}/;
  it("no frontend gates on createConfiguration alone", async () => {
    const { Glob } = await import("bun");
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(import.meta.dir, "../../..");
    const offenders: string[] = [];
    for (const pattern of ["core/*-frontend/src/**/*.tsx", "core/*-frontend/src/**/*.ts", "plugins/*-frontend/src/**/*.tsx"]) {
      for await (const file of new Glob(pattern).scan(root)) {
        if (file.endsWith("create-gate.ts") || /\.test\.tsx?$/.test(file)) continue;
        if (ALONE.test(readFileSync(join(root, file), "utf8"))) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the guard catches the original gate", () => {
    expect(ALONE.test("gate={{ procedure: healthCheckContract.createConfiguration }}")).toBe(true);
  });
});
