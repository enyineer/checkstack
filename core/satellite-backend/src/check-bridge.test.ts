import { describe, it, expect, mock } from "bun:test";
import type { ResultMessage } from "@checkstack/satellite-common";
import {
  SatelliteCheckBridgeRegistryImpl,
  type SatelliteCheckBridge,
} from "./check-bridge";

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
    ingestResult: mock(async () => {}),
    resolveConfigSecrets: mock(async () => ({ strategy: {}, collectors: {} })),
  };
}

describe("SatelliteCheckBridgeRegistryImpl", () => {
  it("serves an empty assignment list when no bridge is registered", async () => {
    const registry = new SatelliteCheckBridgeRegistryImpl();
    expect(
      await registry.getAssignmentsForSatellite({ satelliteId: "s" }),
    ).toEqual([]);
  });

  it("rejects ingest and secret resolution when no bridge is registered", async () => {
    const registry = new SatelliteCheckBridgeRegistryImpl();
    await expect(
      registry.ingestResult({ satelliteId: "s", sourceLabel: "l", result }),
    ).rejects.toThrow("No health-check bridge");
    await expect(
      registry.resolveConfigSecrets({ satelliteId: "s", configId: "cfg" }),
    ).rejects.toThrow("No health-check bridge");
  });

  it("delegates every call to the registered bridge", async () => {
    const registry = new SatelliteCheckBridgeRegistryImpl();
    const bridge = makeBridge();
    registry.registerCheckBridge(bridge);

    await registry.getAssignmentsForSatellite({ satelliteId: "s" });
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
    const registry = new SatelliteCheckBridgeRegistryImpl();
    await registry.notifyAssignmentsChanged();
    const pusher = mock(async () => {});
    registry.bindAssignmentPusher(pusher);
    await registry.notifyAssignmentsChanged();
    expect(pusher).toHaveBeenCalledTimes(1);
  });
});
