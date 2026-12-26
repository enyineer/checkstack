import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  createMockRpcContext,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { createRouter } from "./router";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

/**
 * `getAnomalyAssignmentConfig` is gated `parent` on `catalog.system`; the
 * override it returns belongs to a health check that may be team-private. A
 * caller who cannot read that check gets `null` (and the store is never
 * read), end to end through the REAL router.
 *
 * World: S1 has a team-1 Viewer; checks `c-pub` and `c-priv` are on S1;
 * `c-priv` is private to team-2.
 */

const READ_RULES = ["healthcheck.healthcheck.read", "catalog.system.read"];
const SYSTEM_ID = "11111111-1111-4111-8111-111111111111";
const PUB = "22222222-2222-4222-8222-222222222222";
const PRIV = "33333333-3333-4333-8333-333333333333";

function scenario() {
  const world = createInheritanceWorld({
    childType: healthCheckResourceTypes.configuration,
    kind: "operational",
  });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setTeams({ userId: "owner", teamIds: ["team-2"] });
  world.setSystemTuples({
    systemId: SYSTEM_ID,
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  world.setLinks({ childId: PUB, systemIds: [SYSTEM_ID] });
  world.setLinks({ childId: PRIV, systemIds: [SYSTEM_ID] });
  world.setChildTuples({
    childId: PRIV,
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  const getAnomalyAssignmentConfig = mock(async () => ({
    version: 2,
    data: { enabled: false },
  }));
  const service = {
    getAnomalyAssignmentConfig,
  } as unknown as AnomalyService;
  const router = createRouter(
    service,
    createMockRpcContext().logger,
    {} as AnomalyRouterCache,
  );
  return { world, router, getAnomalyAssignmentConfig };
}

describe("getAnomalyAssignmentConfig hides the override of a private check", () => {
  it("returns null for a global reader who cannot read the private check", async () => {
    const { world, router, getAnomalyAssignmentConfig } = scenario();
    const out = await call(
      router.getAnomalyAssignmentConfig,
      { systemId: SYSTEM_ID, configurationId: PRIV },
      {
        context: world.caller({
          userId: "gina",
          pluginId: "anomaly",
          rules: READ_RULES,
        }),
      },
    );
    expect(out).toBeNull();
    expect(getAnomalyAssignmentConfig).not.toHaveBeenCalled();
  });

  it("returns the override of a readable check", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.getAnomalyAssignmentConfig,
      { systemId: SYSTEM_ID, configurationId: PUB },
      {
        context: world.caller({
          userId: "gina",
          pluginId: "anomaly",
          rules: READ_RULES,
        }),
      },
    );
    expect(out?.data).toEqual({ enabled: false });
  });

  it("returns the private check's override to its owning team", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.getAnomalyAssignmentConfig,
      { systemId: SYSTEM_ID, configurationId: PRIV },
      {
        context: world.caller({
          userId: "owner",
          pluginId: "anomaly",
          rules: READ_RULES,
        }),
      },
    );
    expect(out?.data).toEqual({ enabled: false });
  });
});
