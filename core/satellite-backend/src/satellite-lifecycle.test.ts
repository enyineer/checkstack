import { describe, expect, it, mock } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import type { SatelliteWithStatus } from "@checkstack/satellite-common";
import {
  createSatelliteLifecycle,
  type SatelliteLifecycleStore,
} from "./satellite-lifecycle";

const satellite: SatelliteWithStatus = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "EU West",
  region: "eu-west-1",
  tags: {},
  capabilities: [],
  strategyReadiness: {},
  createdAt: new Date("2026-01-01T00:00:00Z"),
  status: "online",
};

function world({ exists = true }: { exists?: boolean } = {}) {
  const found = exists ? satellite : undefined;
  const service: SatelliteLifecycleStore = {
    createSatellite: async () => ({ satellite, plaintextToken: "csat_1" }),
    updateSatelliteMetadata: async () => found,
    deleteSatellite: async () => {},
    rotateSatelliteToken: async () =>
      found && { satellite: found, plaintextToken: "csat_2" },
    getSatellite: async () => found,
    getSatelliteByName: async () => found,
  };
  const emitAccessRevoked = mock(async () => {});
  const lifecycle = createSatelliteLifecycle({
    service,
    signalService: { broadcast: async () => {} },
    logger: createMockLogger(),
    removeProblems: async () => {},
    emitRemoved: async () => {},
    emitAccessRevoked,
  });
  return { lifecycle, emitAccessRevoked };
}

describe("ending the access of a satellite", () => {
  it("a replaced token closes the connections opened with the old one", async () => {
    const { lifecycle, emitAccessRevoked } = world();
    await lifecycle.rotateSatelliteToken({ id: satellite.id });
    expect(emitAccessRevoked).toHaveBeenCalledWith({
      satelliteId: satellite.id,
      reason: "token-replaced",
    });
  });

  it("so does deleting the satellite", async () => {
    const { lifecycle, emitAccessRevoked } = world();
    await lifecycle.deleteSatellite({ id: satellite.id, caller: "rpc" });
    expect(emitAccessRevoked).toHaveBeenCalledWith({
      satelliteId: satellite.id,
      reason: "deleted",
    });
  });

  it("the new token is returned even when the message cannot be sent", async () => {
    const { lifecycle, emitAccessRevoked } = world();
    emitAccessRevoked.mockImplementation(async () => {
      throw new Error("bus down");
    });
    const rotated = await lifecycle.rotateSatelliteToken({ id: satellite.id });
    expect(rotated?.plaintextToken).toBe("csat_2");
  });

  it("an unknown satellite is left alone", async () => {
    const { lifecycle, emitAccessRevoked } = world({ exists: false });
    expect(
      await lifecycle.rotateSatelliteToken({ id: satellite.id }),
    ).toBeUndefined();
    expect(emitAccessRevoked).not.toHaveBeenCalled();
  });
});
