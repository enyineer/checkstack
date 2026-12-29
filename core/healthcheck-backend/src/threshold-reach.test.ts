import { describe, expect, it } from "bun:test";
import type { StateThresholds } from "@checkstack/healthcheck-common";
import { HealthCheckService } from "./service";
import { assertReachableThresholds } from "./threshold-reach";

const windowOf = (unhealthy: number): StateThresholds => ({
  mode: "window",
  windowSize: 5,
  degraded: { minFailureCount: 3 },
  unhealthy: { minFailureCount: unhealthy },
});

describe("assertReachableThresholds", () => {
  it("refuses more failed runs than the window counts", () => {
    expect(() => assertReachableThresholds({ thresholds: windowOf(7) })).toThrow(
      /could never be Down.*7 failed runs.*last 5 runs/,
    );
  });

  it("accepts reachable, consecutive and absent thresholds", () => {
    assertReachableThresholds({ thresholds: windowOf(5) });
    assertReachableThresholds({ thresholds: undefined });
    assertReachableThresholds({
      thresholds: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 500 } },
    });
  });
});

describe("saving thresholds", () => {
  // Refused before the database is touched, so none is wired.
  const service = new HealthCheckService({} as never, {} as never, {} as never);
  const assignmentDefaults = { stateThresholds: windowOf(7) };
  const configuration = { name: "API", strategyId: "http", config: {}, intervalSeconds: 60 };

  it.each([
    ["for all systems of a new check", () => service.createConfiguration({ ...configuration, assignmentDefaults })],
    ["for all systems of a check", () => service.updateConfiguration("c1", { assignmentDefaults })],
    [
      "for one system",
      () => service.associateSystem({ systemId: "s1", configurationId: "c1", stateThresholds: windowOf(7) }),
    ],
    [
      "for the system of a new check",
      () => service.createAndAssign({ configuration, systemId: "s1", stateThresholds: windowOf(7) }),
    ],
  ])("refuses unreachable ones %s", async (_where, save) => {
    await expect((async () => save())()).rejects.toThrow(/could never be Down/);
  });
});
