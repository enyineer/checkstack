import { describe, it, expect, mock } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { type AutomationHealthStateProvider } from "@checkstack/automation-backend-api/host";
import { AutomationHealthStateRegistry } from "./health-state-provider";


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
    registry.forPlugin({ owner: { pluginId: "healthcheck" } }).register(provider);
    expect(registry.current()).toBe(provider);
    await registry.current()?.getHealthState({ systemId: "s" });
    expect(provider.getHealthState).toHaveBeenCalledWith({ systemId: "s" });
  });

  it("throws naming both plugins when a second plugin contributes a provider", () => {
    const registry = new AutomationHealthStateRegistry();
    registry.forPlugin({ owner: { pluginId: "health-a" } }).register(makeProvider());
    expect(() =>
      registry.forPlugin({ owner: { pluginId: "health-b" } }).register(makeProvider()),
    ).toThrow(/health-a.*health-b/);
  });

  it("drops the provider when its plugin is uninstalled", () => {
    const registry = new AutomationHealthStateRegistry();
    registry
      .forPlugin({ owner: { pluginId: "health-uninstalled" } })
      .register(makeProvider());
    unregisterAllRegistriesByOwner({ pluginId: "health-uninstalled" });
    expect(registry.current()).toBeUndefined();
  });
});
