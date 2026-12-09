import { describe, it, expect, mock } from "bun:test";
import {
  AutomationHealthStateRegistry,
  type AutomationHealthStateProvider,
} from "./health-state-provider";


function makeProvider(): AutomationHealthStateProvider {
  return {
    getHealthState: mock(async () => ({
      status: "healthy",
      inStatusSince: null,
      inStatusForMs: 0,
      inMaintenance: false,
      transitionsInWindow: 0,
      transitionWindowMinutes: 60,
      evaluatedAt: new Date(0),
    })),
    getBulkHealthState: mock(async () => ({ states: {} })),
  };
}

describe("AutomationHealthStateRegistry", () => {
  it("has no provider until one is contributed (sensing layer fails open)", () => {
    expect(new AutomationHealthStateRegistry().current()).toBeUndefined();
  });

  it("serves the contributed provider", async () => {
    const registry = new AutomationHealthStateRegistry();
    const provider = makeProvider();
    registry.registerHealthStateProvider(provider);
    expect(registry.current()).toBe(provider);
    await registry.current()?.getHealthState({ systemId: "s" });
    expect(provider.getHealthState).toHaveBeenCalledWith({ systemId: "s" });
  });
});
