import { describe, expect, it, mock } from "bun:test";
import { DiskCollector, type DiskConfig } from "./disk";
import type { SshTransportClient } from "@checkstack/healthcheck-ssh-common";

const HEADER = "Filesystem     1024-blocks     Used Available Capacity Mounted on";
const GB = 1024 * 1024;

describe("DiskCollector", () => {
  const createMockClient = (
    dfOutput: string = `${HEADER}\n/dev/sda1 ${100 * GB} ${45 * GB} ${55 * GB} 45% /`,
  ): SshTransportClient => ({
    exec: mock(() =>
      Promise.resolve({
        exitCode: 0,
        stdout: dfOutput,
        stderr: "",
      }),
    ),
  });

  describe("execute", () => {
    it.each([
      ["a path that does not exist", { exitCode: 1, stdout: "", stderr: "df: /missing: No such file or directory" }, "No such file or directory"],
      ["a host without df", { exitCode: 127, stdout: "", stderr: "sh: df: not found" }, "exit code 127"],
      ["a filesystem without a size", { exitCode: 0, stdout: `${HEADER}\nproc 0 0 0 - /proc`, stderr: "" }, "Could not read the disk usage"],
      ["only a header", { exitCode: 1, stdout: HEADER, stderr: "" }, "exit code 1"],
    ])("fails when nothing was measured: %s", async (_name, output, expected) => {
      const outcome = await new DiskCollector().execute({
        config: { mountPoint: "/missing" },
        client: { exec: async () => output },
        pluginId: "test",
      });
      expect(outcome.error).toContain(expected);
    });

    it("rounds up to full GB and copes with a space in the filesystem name", async () => {
      const outcome = await new DiskCollector().execute({
        config: { mountPoint: "/Volumes" },
        client: createMockClient(`${HEADER}\nmap auto home 264212084 20415000 51985188 29% /Volumes`),
        pluginId: "test",
      });
      expect(outcome.error).toBeUndefined();
      expect(outcome.result).toMatchObject({
        filesystem: "map auto home", totalGb: 252, usedGb: 20, availableGb: 50, usedPercent: 29,
      });
    });

    it("should collect disk usage for mount point", async () => {
      const collector = new DiskCollector();
      const client = createMockClient();

      const result = await collector.execute({
        config: { mountPoint: "/" },
        client,
        pluginId: "test",
      });

      expect(result.result.filesystem).toBe("/dev/sda1");
      expect(result.result.totalGb).toBe(100);
      expect(result.result.usedGb).toBe(45);
      expect(result.result.availableGb).toBe(55);
      expect(result.result.usedPercent).toBe(45);
      expect(result.result.mountPoint).toBe("/");
    });

    it("should handle different mount points", async () => {
      const collector = new DiskCollector();
      const client = createMockClient(
        `${HEADER}\n/dev/sdb1 ${500 * GB} ${200 * GB} ${300 * GB} 40% /data`,
      );

      const result = await collector.execute({
        config: { mountPoint: "/data" },
        client,
        pluginId: "test",
      });

      expect(result.result.filesystem).toBe("/dev/sdb1");
      expect(result.result.totalGb).toBe(500);
      expect(result.result.usedPercent).toBe(40);
      expect(result.result.mountPoint).toBe("/data");
    });

    it("should pass mount point to df command", async () => {
      const collector = new DiskCollector();
      const client = createMockClient();

      await collector.execute({
        config: { mountPoint: "/var" },
        client,
        pluginId: "test",
      });

      expect(client.exec).toHaveBeenCalledWith("df -Pk '/var'");
    });
  });

  describe("mergeResult", () => {
    it("leaves a run that measured nothing out of the average", () => {
      const run = { id: "1", latencyMs: 100, timestamp: new Date() };
      const failed = {
        ...run,
        status: "unhealthy" as const,
        metadata: { filesystem: "", totalGb: 0, usedGb: 0, availableGb: 0, usedPercent: 0, mountPoint: "/", _collectorError: "command not found" },
      };
      const measured = { ...run, status: "healthy" as const, metadata: { filesystem: "/dev/sda1", totalGb: 100, usedGb: 80, availableGb: 20, usedPercent: 80, mountPoint: "/" } };
      const collector = new DiskCollector();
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

    it("should calculate average and max disk usage", () => {
      const collector = new DiskCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            filesystem: "/dev/sda1",
            totalGb: 100,
            usedGb: 30,
            availableGb: 70,
            usedPercent: 30,
            mountPoint: "/",
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            filesystem: "/dev/sda1",
            totalGb: 100,
            usedGb: 50,
            availableGb: 50,
            usedPercent: 50,
            mountPoint: "/",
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

      expect(aggregated.avgUsedPercent.avg).toBe(40);
      expect(aggregated.maxUsedPercent.max).toBe(50);
    });
  });

  describe("metadata", () => {
    it("should have correct static properties", () => {
      const collector = new DiskCollector();

      expect(collector.id).toBe("disk");
      expect(collector.label).toBe("Disk metrics");
      expect(collector.supportedPlugins).toHaveLength(1);
    });
  });
});
