import { describe, it, expect, mock } from "bun:test";
import type { ResultMessage } from "@checkstack/satellite-common";
import { createSatelliteCheckBridge } from "./satellite-bridge";
import type { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import type { HealthRunReaction } from "./queue-executor";

const result: ResultMessage = {
  type: "result",
  configId: "cfg",
  systemId: "sys",
  status: "unhealthy",
  latencyMs: 10,
  executedAt: "2026-01-01T00:00:00.000Z",
  environmentId: "env",
};

function build({
  react,
}: {
  react?: (run: HealthRunReaction) => Promise<void>;
}) {
  const service = {
    getAssignmentsForSatellite: mock(async () => []),
    processSatelliteResult: mock(async () => ({
      status: "degraded" as const,
      resultRecord: { k: 1 },
      configName: "Check",
    })),
    insertSatelliteRun: mock(async () => {}),
  };
  const cache = { invalidateSystem: mock(async () => {}) };
  const bridge = createSatelliteCheckBridge({
    service: service as unknown as HealthCheckService,
    cache: cache as unknown as HealthCheckCache,
    catalogClient: {
      getSystem: mock(async () => ({ name: "Payments" })),
    } as never,
    reactToSatelliteRun: react,
    registry: {} as never,
    collectorRegistry: {} as never,
    secretDeps: {} as never,
  });
  return { bridge, service, cache };
}

describe("satellite check bridge (healthcheck side)", () => {
  it("serves a satellite's assignments from the service", async () => {
    const { bridge, service } = build({});
    expect(await bridge.getAssignmentsForSatellite({ satelliteId: "sat" })).toEqual([]);
    expect(service.getAssignmentsForSatellite).toHaveBeenCalledWith("sat");
  });

  it("ingests through the shared post-run path, tagging the satellite as the source", async () => {
    const react = mock(async (_run: HealthRunReaction) => {});
    const { bridge, service } = build({ react });
    await bridge.ingestResult({
      satelliteId: "sat",
      sourceLabel: "EU (eu-west)",
      result,
    });
    expect(service.insertSatelliteRun).not.toHaveBeenCalled();
    const run = (react.mock.calls[0] as unknown as [HealthRunReaction])[0];
    expect(run).toMatchObject({
      systemId: "sys",
      systemName: "Payments",
      configId: "cfg",
      configName: "Check",
      environmentId: "env",
      status: "degraded",
      sourceId: "sat",
      sourceLabel: "EU (eu-west)",
    });
  });

  it("falls back to a bare persist plus cache refresh when no reactor is wired", async () => {
    const { bridge, service, cache } = build({});
    await bridge.ingestResult({
      satelliteId: "sat",
      sourceLabel: "label",
      result: { ...result, environmentId: undefined },
    });
    expect(service.insertSatelliteRun).toHaveBeenCalledTimes(1);
    expect((service.insertSatelliteRun.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({
      environmentId: null,
      sourceId: "sat",
    });
    expect(cache.invalidateSystem).toHaveBeenCalledWith("sys");
  });

  it("refuses config secrets for an assignment the satellite does not own", async () => {
    const { bridge } = build({});
    await expect(
      bridge.resolveConfigSecrets({ satelliteId: "sat", configId: "other" }),
    ).rejects.toThrow('No assignment "other" for this satellite');
  });
});
