import { describe, it, expect, mock } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { ResultMessage } from "@checkstack/satellite-common";
import { satelliteCheckBridgeExtensionPoint, type SatelliteCheckBridge } from "@checkstack/satellite-backend-api/host";
import { SatelliteCheckBridgeHost } from "./check-bridge";

const result: ResultMessage = {
  type: "result",
  configId: "cfg",
  systemId: "sys",
  status: "healthy",
  executedAt: "2026-01-01T00:00:00.000Z",
};

function makeBridge(): SatelliteCheckBridge {
  return {
    getAssignmentsForSatellite: mock(async () => []),
    getAssignedCheck: mock(async () => undefined),
    ingestResult: mock(async () => {}),
    resolveConfigSecrets: mock(async () => ({ strategy: {}, collectors: {} })),
  };
}

describe("SatelliteCheckBridgeHost", () => {
  it("serves an empty assignment list when no bridge is registered", async () => {
    const registry = new SatelliteCheckBridgeHost();
    expect(
      await registry.getAssignmentsForSatellite({ satelliteId: "s" }),
    ).toEqual([]);
  });

  it("degrades the same way for every call when no bridge is registered", async () => {
    const registry = new SatelliteCheckBridgeHost();
    // A satellite gets nothing to run, a stray result is dropped, no secrets
    // resolve: none of them throws into the WebSocket handler.
    expect(
      await registry.getAssignmentsForSatellite({ satelliteId: "s" }),
    ).toEqual([]);
    await expect(
      registry.ingestResult({ satelliteId: "s", sourceLabel: "l", result }),
    ).resolves.toBeUndefined();
    expect(
      await registry.resolveConfigSecrets({
        satelliteId: "s",
        configId: "cfg",
      }),
    ).toEqual({ strategy: {}, collectors: {} });
  });

  it("is a single-owner extension point", () => {
    expect(satelliteCheckBridgeExtensionPoint.singleContributor).toBe(true);
  });

  it("gives contributors a handle that is not the host", () => {
    const registry = new SatelliteCheckBridgeHost();
    const handle = registry.forOwner({ pluginId: "healthcheck" });
    expect(Object.keys(handle).toSorted()).toEqual([
      "notifyAssignmentsChanged",
      "register",
      "runTest",
    ]);
    expect(handle).not.toBe(registry);
  });

  it("delegates every call to the registered bridge", async () => {
    const registry = new SatelliteCheckBridgeHost();
    const bridge = makeBridge();
    registry.forOwner({ pluginId: "healthcheck" }).register(bridge);

    await registry.getAssignmentsForSatellite({ satelliteId: "s" });
    await registry.getAssignedCheck({ satelliteId: "s", configId: "cfg" });
    expect(bridge.getAssignedCheck).toHaveBeenCalledWith({
      satelliteId: "s",
      configId: "cfg",
    });
    await registry.ingestResult({ satelliteId: "s", sourceLabel: "l", result });
    await registry.resolveConfigSecrets({ satelliteId: "s", configId: "cfg" });

    expect(bridge.getAssignmentsForSatellite).toHaveBeenCalledWith({
      satelliteId: "s",
    });
    expect(bridge.ingestResult).toHaveBeenCalledWith({
      satelliteId: "s",
      sourceLabel: "l",
      result,
    });
    expect(bridge.resolveConfigSecrets).toHaveBeenCalledWith({
      satelliteId: "s",
      configId: "cfg",
    });
  });

  it("relays assignment changes to the bound pusher and no-ops before binding", async () => {
    const registry = new SatelliteCheckBridgeHost();
    await registry.notifyAssignmentsChanged();
    const pusher = mock(async () => {});
    registry.bindAssignmentPusher(pusher);
    await registry.notifyAssignmentsChanged();
    expect(pusher).toHaveBeenCalledTimes(1);
  });

  it("throws when a second plugin contributes a bridge, naming both", () => {
    const registry = new SatelliteCheckBridgeHost();
    registry.forOwner({ pluginId: "healthcheck" }).register(makeBridge());
    expect(() =>
      registry.forOwner({ pluginId: "rogue" }).register(makeBridge()),
    ).toThrow(/'healthcheck'.*'rogue'/);
  });

  it("drops the bridge when its plugin is uninstalled", async () => {
    const registry = new SatelliteCheckBridgeHost();
    registry.forOwner({ pluginId: "bridge-owner" }).register(makeBridge());
    unregisterAllRegistriesByOwner({ pluginId: "bridge-owner" });
    expect(
      await registry.getAssignmentsForSatellite({ satelliteId: "s" }),
    ).toEqual([]);
  });
});
