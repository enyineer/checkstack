import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { createHealthCheckMutations } from "./config-mutations";
import type { SatelliteReadinessReader } from "./satellite-readiness-guard";

const BROWSER = "healthcheck-browser.browser";

/**
 * The shared write path refuses to assign a check to a satellite that reported
 * it cannot run the strategy, BEFORE anything is written, for every caller
 * (RPC router, GitOps) because the guard lives in `createHealthCheckMutations`.
 */
function build({ readSatellites }: { readSatellites?: SatelliteReadinessReader }) {
  const associateSystem = mock(async () => {});
  const service = {
    getConfiguration: mock(async () => ({
      id: "cfg-1",
      name: "Checkout flow",
      strategyId: BROWSER,
    })),
    associateSystem,
    createAndAssign: mock(async () => ({ id: "cfg-new", name: "x" })),
  };
  const mutations = createHealthCheckMutations({
    service: service as never,
    database: {} as never,
    registry: {
      getStrategy: () => ({ label: "Browser", config: { schema: z.object({}) } }),
      getStrategiesWithMeta: () => [],
    } as never,
    collectorRegistry: { getCollector: () => ({}), getCollectors: () => [] } as never,
    catalogClient: {} as never,
    cache: undefined,
    getEmitHook: () => undefined,
    readSatellites,
    logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
  });
  return { mutations, associateSystem, service };
}

const actor = { source: "api" as const, name: "tester" };

const unready: SatelliteReadinessReader = async () => [
  {
    id: "sat-paris",
    name: "Paris",
    strategyReadiness: {
      [BROWSER]: { ready: false, reason: "No browser is installed here.", code: "missing", needs: "browser" },
    },
  },
];

describe("associateSystem satellite readiness", () => {
  it("refuses a satellite that cannot run the strategy and writes nothing", async () => {
    const { mutations, associateSystem } = build({ readSatellites: unready });
    await expect(
      mutations.associateSystem({
        assignment: {
          systemId: "sys-1",
          configurationId: "cfg-1",
          satelliteIds: ["sat-paris"],
        },
        actor,
        queueManager: {} as never,
        alreadyAssociated: false,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Paris has no browser installed. Choose another satellite.",
    });
    expect(associateSystem).not.toHaveBeenCalled();
  });

  it("createAndAssign refuses too, before creating the configuration", async () => {
    const { mutations, service } = build({ readSatellites: unready });
    await expect(
      mutations.createAndAssign({
        input: {
          configuration: {
            name: "Checkout flow",
            strategyId: BROWSER,
            config: {},
            collectors: [],
            intervalSeconds: 60,
          },
          systemId: "sys-1",
          satelliteIds: ["sat-paris"],
        } as never,
        actor,
        queueManager: {} as never,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(service.createAndAssign).not.toHaveBeenCalled();
  });
});
