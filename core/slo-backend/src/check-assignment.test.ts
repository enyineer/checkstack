import { describe, expect, it, mock } from "bun:test";
import { assertHealthCheckOnSystem } from "./check-assignment";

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
