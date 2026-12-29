import { describe, expect, it, mock } from "bun:test";
import { MemoryCollector, type MemoryConfig } from "./memory";
import type { SshTransportClient } from "@checkstack/healthcheck-ssh-common";

describe("MemoryCollector", () => {
  const createMockClient = (
    freeOutput: string = `              total        used        free      shared  buff/cache   available
Mem:          16000        4000        8000         500        4000       12000
Swap:          4096         512        3584`,
  ): SshTransportClient => ({
    exec: mock(() =>
      Promise.resolve({
        exitCode: 0,
        stdout: freeOutput,
        stderr: "",
      }),
    ),
  });

  describe("execute", () => {
    it("should collect memory usage", async () => {
      const collector = new MemoryCollector();
      const client = createMockClient();

      const result = await collector.execute({
        config: { includeSwap: false, includeBuffersCache: false },
        client,
        pluginId: "test",
      });

      expect(result.result.totalMb).toBe(16000);
      expect(result.result.usedMb).toBe(4000);
      expect(result.result.freeMb).toBe(8000);
      expect(result.result.usedPercent).toBe(25);
    });

    it("fails when nothing was measured", async () => {
      const outcome = await new MemoryCollector().execute({
        config: { includeSwap: true, includeBuffersCache: false },
        client: { exec: async () => ({ exitCode: 127, stdout: "", stderr: "sh: free: not found" }) },
        pluginId: "test",
      });
      expect(outcome.error).toContain("exit code 127");
      expect(outcome.error).toContain("free: not found");
    });

    it("should include swap when configured", async () => {
      const collector = new MemoryCollector();
      const client = createMockClient();

      const result = await collector.execute({
        config: { includeSwap: true, includeBuffersCache: false },
        client,
        pluginId: "test",
      });

      expect(result.result.swapTotalMb).toBe(4096);
      expect(result.result.swapUsedMb).toBe(512);
    });

    it("should not include swap when not configured", async () => {
      const collector = new MemoryCollector();
      const client = createMockClient();

      const result = await collector.execute({
        config: { includeSwap: false, includeBuffersCache: false },
        client,
        pluginId: "test",
      });

      expect(result.result.swapTotalMb).toBeUndefined();
      expect(result.result.swapUsedMb).toBeUndefined();
    });

    it("should call free -m command", async () => {
      const collector = new MemoryCollector();
      const client = createMockClient();

      await collector.execute({
        config: { includeSwap: false, includeBuffersCache: false },
        client,
        pluginId: "test",
      });

      expect(client.exec).toHaveBeenCalledWith("free -m");
    });
  });

  describe("mergeResult", () => {
    it("leaves a run that measured nothing out of the average", () => {
      const run = { id: "1", latencyMs: 100, timestamp: new Date() };
      const failed = {
        ...run,
        status: "unhealthy" as const,
        metadata: { totalMb: 0, usedMb: 0, freeMb: 0, usedPercent: 0, _collectorError: "command not found" },
      };
      const measured = { ...run, status: "healthy" as const, metadata: { totalMb: 100, usedMb: 80, freeMb: 20, usedPercent: 80 } };
      const collector = new MemoryCollector();
      const first = collector.mergeResult({ existing: undefined, run: failed });
      const second = collector.mergeResult({ existing: first, run: measured });
      const merged = collector.mergeResult({ existing: second, run: failed });
      expect(merged.avgUsedPercent.avg).toBe(80);
      expect(merged.maxUsedPercent).toEqual({ _type: "minmax", min: 80, max: 80 });

      // Only failed runs: the states stay marked as holding no value, also
      // after the platform combined them with another such bucket.
      const onlyFailed = collector.mergeResult({ existing: first, run: failed });
      const combined = collector.aggregatedResult.mergeAggregatedStates({
        a: first,
        b: onlyFailed,
      });
      for (const state of [onlyFailed, combined]) {
        expect(state.avgUsedPercent).toMatchObject({ _count: 0 });
        expect(state.maxUsedPercent).toMatchObject({ _empty: true });
      }
    });

    it("should calculate average and max memory usage", () => {
      const collector = new MemoryCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            totalMb: 16000,
            usedMb: 4000,
            freeMb: 12000,
            usedPercent: 25,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            totalMb: 16000,
            usedMb: 12000,
            freeMb: 4000,
            usedPercent: 75,
          },
        },
      ];

      let aggregated = collector.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = collector.mergeResult({
        existing: aggregated,
        run: runs[1],
      });

      expect(aggregated.avgUsedPercent.avg).toBe(50);
      expect(aggregated.maxUsedPercent.max).toBe(75);
      expect(aggregated.avgUsedMb.avg).toBe(8000);
    });
  });

  describe("metadata", () => {
    it("should have correct static properties", () => {
      const collector = new MemoryCollector();

      expect(collector.id).toBe("memory");
      expect(collector.label).toBe("Memory metrics");
      expect(collector.supportedPlugins).toHaveLength(1);
    });
  });
});
