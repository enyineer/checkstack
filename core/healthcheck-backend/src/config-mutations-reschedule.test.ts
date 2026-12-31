import { describe, expect, it, mock } from "bun:test";
import { createHealthCheckMutations } from "./config-mutations";

const stored = {
  id: "cfg-1",
  name: "check",
  strategyId: "http",
  config: {},
  intervalSeconds: 60,
  paused: false,
};

describe("a configuration update that rewrites many assignments", () => {
  it("updates the schedule of all of them in one reconcile", async () => {
    const listRecurringJobs = mock(async () => [] as string[]);
    const rewrites = ["s1", "s2", "s3"].map((systemId) => ({ systemId }));
    const mutations = createHealthCheckMutations({
      service: {
        updateConfigurationDetailed: async () => ({
          configuration: stored,
          propagation: { rewrites },
        }),
        redactConfiguration: (value: unknown) => value,
        getConfiguration: async () => stored,
        getAssignedSystemIds: async () => ["s1", "s2", "s3"],
      } as never,
      database: {
        insert: () => ({ values: async () => {} }),
        select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => [] }) }) }),
      } as never,
      registry: { getStrategy: () => undefined } as never,
      collectorRegistry: { getCollector: () => undefined } as never,
      catalogClient: {} as never,
      cache: undefined,
      getEmitHook: () => undefined,
      logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
    });

    await mutations.updateConfiguration({
      id: "cfg-1",
      body: { name: "check" },
      actor: { source: "api", name: null },
      queueManager: {
        getQueue: () => ({ listRecurringJobs }),
      } as never,
      stored: stored as never,
    });

    expect(listRecurringJobs).toHaveBeenCalledTimes(1);
  });
});
