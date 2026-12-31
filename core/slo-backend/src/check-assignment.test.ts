import { describe, expect, it, mock } from "bun:test";
import { assertHealthCheckOnSystem, checkNamesFromHealthCheckApi } from "./check-assignment";
import { SloEngine } from "./slo-engine";

describe("assertHealthCheckOnSystem", () => {
  const listAssignedCheckIds = mock(async ({ systemId }: { systemId: string }) =>
    systemId === "sys-1" ? ["hc-1", "hc-2"] : [],
  );

  it("accepts a check assigned to the system", async () => {
    await assertHealthCheckOnSystem({
      systemId: "sys-1",
      healthCheckConfigurationId: "hc-2",
      listAssignedCheckIds,
    });
  });

  it("accepts an objective on the whole system without a lookup", async () => {
    listAssignedCheckIds.mockClear();
    await assertHealthCheckOnSystem({
      systemId: "sys-1",
      healthCheckConfigurationId: undefined,
      listAssignedCheckIds,
    });
    expect(listAssignedCheckIds).not.toHaveBeenCalled();
  });

  it("rejects a check that is not assigned to the system, naming the fix", async () => {
    await expect(
      assertHealthCheckOnSystem({
        systemId: "sys-2",
        healthCheckConfigurationId: "hc-1",
        listAssignedCheckIds,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("not assigned to this system"),
    });
  });
});

describe("checkNamesFromHealthCheckApi", () => {
  type Args = Parameters<typeof checkNamesFromHealthCheckApi>[0];
  const setup = ({ fail = false }: { fail?: boolean } = {}) => {
    const getSystemAssociations = mock(async () => {
      if (fail) throw new Error("not reachable");
      return [{ configurationId: "hc-1", configurationName: "Checkout API health" }];
    });
    const warn = mock(() => {});
    const names = checkNamesFromHealthCheckApi({
      healthCheckClient: { getSystemAssociations } as unknown as Args["healthCheckClient"],
      cache: {
        wrapCheckNames: async (_systemId, load) => load(),
      } as Args["cache"],
      logger: { warn },
    });
    const engine = Object.create(SloEngine.prototype) as SloEngine;
    engine.setCheckNamesResolver(names);
    return { engine, warn, getSystemAssociations };
  };

  it("gives the engine the name of the check an SLO measures", async () => {
    const { engine } = setup();
    expect(
      await engine.getCheckName({
        objective: { systemId: "sys-1", healthCheckConfigurationId: "hc-1" },
      }),
    ).toBe("Checkout API health");
  });

  it("asks nothing for an SLO on the whole system", async () => {
    const { engine, getSystemAssociations } = setup();
    expect(
      await engine.getCheckName({
        objective: { systemId: "sys-1", healthCheckConfigurationId: null },
      }),
    ).toBeNull();
    expect(getSystemAssociations).not.toHaveBeenCalled();
  });

  it("a failed read leaves the name out, and the status works on", async () => {
    const { engine, warn } = setup({ fail: true });
    expect(
      await engine.getCheckName({
        objective: { systemId: "sys-1", healthCheckConfigurationId: "hc-1" },
      }),
    ).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
