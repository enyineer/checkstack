import { describe, it, expect, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { createAutomationHealthStateProvider } from "./automation-health-state";
import type { HealthCheckService } from "./service";

const logger = { debug: mock(), warn: mock() } as unknown as Logger;
const maintenanceClient = {} as never;

describe("createAutomationHealthStateProvider", () => {
  it("delegates a single read to the service with the maintenance client and logger", async () => {
    const state = { status: "unhealthy" };
    const getHealthState = mock(async () => state);
    const provider = createAutomationHealthStateProvider({
      service: { getHealthState } as unknown as HealthCheckService,
      maintenanceClient,
      logger,
    });
    const result = await provider.getHealthState({
      systemId: "sys",
      transitionWindowMinutes: 30,
    });
    expect(result).toBe(state as never);
    expect(getHealthState).toHaveBeenCalledWith({
      systemId: "sys",
      configurationId: undefined,
      transitionWindowMinutes: 30,
      maintenanceClient,
      logger,
    });
  });

  it("wraps the bulk read in a `states` envelope", async () => {
    const states = { a: { status: "healthy" } };
    const getBulkHealthState = mock(async () => states);
    const provider = createAutomationHealthStateProvider({
      service: { getBulkHealthState } as unknown as HealthCheckService,
      maintenanceClient,
      logger,
    });
    const result = await provider.getBulkHealthState({ systemIds: ["a"] });
    expect(result).toEqual({ states } as never);
    expect(getBulkHealthState).toHaveBeenCalledWith({
      systemIds: ["a"],
      transitionWindowMinutes: undefined,
      maintenanceClient,
      logger,
    });
  });
});
