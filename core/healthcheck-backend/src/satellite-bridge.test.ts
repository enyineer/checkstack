import { describe, it, expect, mock } from "bun:test";
import type { ResultMessage } from "@checkstack/satellite-common";
import { createSatelliteCheckBridge, executionTime } from "./satellite-bridge";
import type { HealthCheckService, ProcessedSatelliteResult } from "./service";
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
    getAssignedCheck: mock(async () => undefined),
    isRunRecorded: mock(async () => true),
    processSatelliteResult: mock(async (): Promise<ProcessedSatelliteResult | undefined> => ({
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
      resolveEnvironments: mock(async () => []),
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

  describe("a result that is sent again until it is confirmed", () => {
    const violation = () => Object.assign(new Error("duplicate"), { code: "23505" });
    const ingest = (react: () => Promise<void>, recorded: boolean) => {
      const { bridge, service } = build({ react });
      service.isRunRecorded.mockImplementation(async () => recorded);
      return bridge.ingestResult({
        satelliteId: "sat",
        sourceLabel: "label",
        result: { ...result, resultId: "r1" },
      });
    };

    it("counts as delivered when it was recorded before", async () => {
      const react = mock(async (_run: HealthRunReaction): Promise<void> => {
        throw violation();
      });
      const { bridge } = build({ react });
      await bridge.ingestResult({
        satelliteId: "sat",
        sourceLabel: "label",
        result: { ...result, resultId: "r1" },
      });
      expect(react.mock.calls[0][0]).toMatchObject({
        idempotencyKey: "satellite:sat:r1",
        stampRowTimestamp: true,
      });
    });

    it("fails, so it is sent again, when it was not", async () => {
      await expect(
        ingest(async () => {
          throw violation();
        }, false),
      ).rejects.toThrow("duplicate");
      await expect(
        ingest(async () => {
          throw new Error("db down");
        }, true),
      ).rejects.toThrow("db down");
    });
  });

  it("records nothing for a check that is paused or gone", async () => {
    const react = mock(async (_run: HealthRunReaction) => {});
    const { bridge, service } = build({ react });
    service.processSatelliteResult.mockImplementation(async () => undefined);
    await bridge.ingestResult({ satelliteId: "sat", sourceLabel: "l", result });
    expect(react).not.toHaveBeenCalled();
  });
});

describe("when a satellite ran a check", () => {
  const receivedAt = new Date("2026-01-01T12:00:00.000Z");
  const at = (input: { executedAt: string; ageMs?: number }) =>
    executionTime({ result: input, receivedAt }).toISOString();

  it("is counted back from the arrival, whatever the satellite's clock says", () => {
    expect(at({ executedAt: "2031-01-01T00:00:00.000Z", ageMs: 90_000 })).toBe(
      "2026-01-01T11:58:30.000Z",
    );
  });

  it("is the arrival for an agent that sends no age, even when its clock is slow or fast", () => {
    expect(at({ executedAt: "2026-01-01T11:40:00.000Z" })).toBe(receivedAt.toISOString());
    expect(at({ executedAt: "2031-01-01T00:00:00.000Z" })).toBe(receivedAt.toISOString());
  });

  it("is the arrival when nothing usable was sent", () => {
    expect(at({ executedAt: "yesterday" })).toBe(receivedAt.toISOString());
    expect(at({ executedAt: "", ageMs: 1e300 })).toBe(receivedAt.toISOString());
  });
});
