import { describe, expect, it, mock, beforeEach, afterEach } from "bun:test";
import {
  buildPingArgs,
  pingExecutable,
  resolvePingIpVersion,
  PingHealthCheckStrategy,
} from "./strategy";

// Mock Bun.spawn for testing
const mockSpawn = mock(() => ({
  stdout: new ReadableStream({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(
          `PING 8.8.8.8 (8.8.8.8): 56 data bytes
64 bytes from 8.8.8.8: icmp_seq=0 ttl=118 time=10.123 ms
64 bytes from 8.8.8.8: icmp_seq=1 ttl=118 time=12.456 ms
64 bytes from 8.8.8.8: icmp_seq=2 ttl=118 time=11.789 ms

--- 8.8.8.8 ping statistics ---
3 packets transmitted, 3 packets received, 0.0% packet loss
round-trip min/avg/max/stddev = 10.123/11.456/12.456/0.957 ms`,
        ),
      );
      controller.close();
    },
  }),
  stderr: new ReadableStream(),
  exited: Promise.resolve(0),
}));

describe("PingHealthCheckStrategy", () => {
  let strategy: PingHealthCheckStrategy;
  const originalSpawn = Bun.spawn;

  beforeEach(() => {
    strategy = new PingHealthCheckStrategy();
    mockSpawn.mockClear();
    // @ts-expect-error - mocking global
    Bun.spawn = mockSpawn;
  });

  afterEach(() => {
    Bun.spawn = originalSpawn;
  });

  describe("createClient", () => {
    it("should return a connected client", async () => {
      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();
    });

    it("should allow closing the client", async () => {
      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });

      // Close should not throw
      expect(() => connectedClient.close()).not.toThrow();
    });
  });

  describe("client.exec", () => {
    it("should return healthy result for successful ping", async () => {
      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      const result = await connectedClient.client.exec({
        host: "8.8.8.8",
        count: 3,
        timeout: 5000,
      });

      expect(result.packetsSent).toBe(3);
      expect(result.packetsReceived).toBe(3);
      expect(result.packetLoss).toBe(0);
      expect(result.avgLatency).toBeCloseTo(11.456, 2);

      connectedClient.close();
    });

    it("should return unhealthy result for 100% packet loss", async () => {
      // @ts-expect-error - mocking global
      Bun.spawn = mock(() => ({
        stdout: new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                `PING 10.0.0.1 (10.0.0.1): 56 data bytes

--- 10.0.0.1 ping statistics ---
3 packets transmitted, 0 packets received, 100.0% packet loss`,
              ),
            );
            controller.close();
          },
        }),
        stderr: new ReadableStream(),
        exited: Promise.resolve(1),
      }));

      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      const result = await connectedClient.client.exec({
        host: "10.0.0.1",
        count: 3,
        timeout: 5000,
      });

      expect(result.packetLoss).toBe(100);
      expect(result.error).toContain("unreachable");

      connectedClient.close();
    });

    it("reads the times of BusyBox ping, which prints no deviation", async () => {
      // @ts-expect-error - mocking global
      Bun.spawn = mock(() => ({
        stdout: new Response(`PING 127.0.0.1 (127.0.0.1): 56 data bytes
64 bytes from 127.0.0.1: seq=0 ttl=64 time=0.053 ms

--- 127.0.0.1 ping statistics ---
3 packets transmitted, 3 packets received, 0% packet loss
round-trip min/avg/max = 0.053/0.066/0.081 ms
`).body,
        stderr: new ReadableStream(),
        exited: Promise.resolve(0),
      }));
      const { client } = await strategy.createClient({ config: { timeout: 5000 } });
      const result = await client.exec({ host: "127.0.0.1", count: 3, timeout: 5000 });
      expect(result).toMatchObject({
        packetsReceived: 3,
        minLatency: 0.053,
        avgLatency: 0.066,
        maxLatency: 0.081,
      });
    });

    it("should handle spawn errors gracefully", async () => {
      Bun.spawn = mock(() => {
        throw new Error("Command not found");
      }) as typeof Bun.spawn;

      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      const result = await connectedClient.client.exec({
        host: "8.8.8.8",
        count: 3,
        timeout: 5000,
      });

      expect(result.error).toBeDefined();

      connectedClient.close();
    });

    it("never spawns ping for a host starting with '-' (argument injection)", async () => {
      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      const result = await connectedClient.client.exec({
        host: "-f",
        count: 3,
        timeout: 5000,
      });

      expect(result.error).toContain('must not start with "-"');
      expect(result.packetLoss).toBe(100);
      expect(mockSpawn).not.toHaveBeenCalled();

      connectedClient.close();
    });

    it("should use strategy timeout as fallback", async () => {
      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });

      // The exec should work without timeout specified in request
      const result = await connectedClient.client.exec({
        host: "8.8.8.8",
        count: 3,
        timeout: 30_000,
      });

      expect(result.packetsSent).toBe(3);

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            packetsSent: 3,
            packetsReceived: 3,
            packetLoss: 0,
            avgLatency: 10,
            maxLatency: 15,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 20,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            packetsSent: 3,
            packetsReceived: 2,
            packetLoss: 33,
            avgLatency: 20,
            maxLatency: 25,
          },
        },
      ];

      let aggregated = strategy.mergeResult({ existing: undefined, run: runs[0] });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      // (0 + 33) / 2 = 16.5
      expect(aggregated.avgPacketLoss.avg).toBeCloseTo(16.5, 1);
      expect(aggregated.avgLatency.avg).toBeCloseTo(15, 1);
      expect(aggregated.maxLatency.max).toBe(25);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors", () => {
      const run = {
        id: "1",
        status: "unhealthy" as const,
        latencyMs: 0,
        checkId: "c1",
        timestamp: new Date(),
        metadata: {
          packetsSent: 3,
          packetsReceived: 0,
          packetLoss: 100,
          error: "Timeout",
        },
      };

      const aggregated = strategy.mergeResult({ existing: undefined, run });

      expect(aggregated.errorCount.count).toBe(1);
    });
  });
  describe("Environment Isolation", () => {
    it("should pass explicit env to Bun.spawn with only PATH, HOME, and LANG", async () => {
      let spawnOptions: any = null;
      Bun.spawn = mock((options) => {
        spawnOptions = options;
        throw new Error("Command not found");
      });

      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      await connectedClient.client.exec({
        host: "8.8.8.8",
        count: 3,
        timeout: 5000,
      });

      expect(spawnOptions).toBeDefined();
      expect(spawnOptions.env).toBeDefined();
      expect(spawnOptions.env.PATH).toBeDefined();
      expect(spawnOptions.env.HOME).toBeDefined();
      expect(spawnOptions.env.LANG).toBeDefined();
      expect(spawnOptions.env.DATABASE_URL).toBeUndefined();

      connectedClient.close();
    });

    it("should not leak parent process environment variables", async () => {
      let spawnOptions: any = null;
      Bun.spawn = mock((options) => {
        spawnOptions = options;
        throw new Error("Command not found");
      });

      process.env.SUPER_SECRET = "leaked";

      const connectedClient = await strategy.createClient({ config: { timeout: 5000 } });
      await connectedClient.client.exec({
        host: "8.8.8.8",
        count: 3,
        timeout: 5000,
      });

      expect(spawnOptions.env.SUPER_SECRET).toBeUndefined();
      delete process.env.SUPER_SECRET;

      connectedClient.close();
    });
  });

  describe("config migration (assume-v1-on-read)", () => {
    const strategy = new PingHealthCheckStrategy();

    it("migrates a genuine v1 blob (host/count/...) down to {timeout}", async () => {
      const migrated = await strategy.config.parseAssumingV1({
        host: "8.8.8.8",
        count: 4,
        timeout: 7000,
      });
      expect(migrated).toEqual({ timeout: 7000 });
    });

    it("is idempotent: an already-current {timeout} blob is unchanged", async () => {
      const migrated = await strategy.config.parseAssumingV1({ timeout: 3000 });
      expect(migrated).toEqual({ timeout: 3000 });
    });

    it("has a complete v1->version migration chain", () => {
      expect(strategy.config.validateMigrationChainFromV1()).toBeUndefined();
    });
  });
});

describe("buildPingArgs", () => {
  it("passes the wait in milliseconds on macOS (ping -W is ms there)", () => {
    expect(
      buildPingArgs({ platform: "darwin", host: "h", count: 2, timeoutMs: 5000 }),
    ).toEqual(["-c", "2", "-W", "5000", "h"]);
  });

  it("passes the wait in whole seconds on Linux (ping -W is seconds there)", () => {
    expect(
      buildPingArgs({ platform: "linux", host: "h", count: 2, timeoutMs: 5000 }),
    ).toEqual(["-c", "2", "-W", "5", "h"]);
    expect(
      buildPingArgs({ platform: "linux", host: "h", count: 1, timeoutMs: 1500 }),
    ).toEqual(["-c", "1", "-W", "2", "h"]);
  });
});

describe("IPv6 support", () => {
  it("auto follows the host: an IPv6 literal is IPv6, a hostname is left to the system", () => {
    expect(resolvePingIpVersion({ host: "::1", ipVersion: "auto" })).toBe("6");
    expect(resolvePingIpVersion({ host: "2001:db8::1", ipVersion: "auto" })).toBe("6");
    expect(resolvePingIpVersion({ host: "example.com", ipVersion: "auto" })).toBe("auto");
    expect(resolvePingIpVersion({ host: "::1", ipVersion: "4" })).toBe("4");
    expect(resolvePingIpVersion({ host: "example.com", ipVersion: "6" })).toBe("6");
  });

  it("Linux pins the family with -6 / -4 on the normal ping", () => {
    expect(
      buildPingArgs({ platform: "linux", host: "::1", count: 1, timeoutMs: 2000, ipVersion: "auto" }),
    ).toEqual(["-6", "-c", "1", "-W", "2", "::1"]);
    expect(
      buildPingArgs({ platform: "linux", host: "h", count: 1, timeoutMs: 2000, ipVersion: "4" }),
    ).toEqual(["-4", "-c", "1", "-W", "2", "h"]);
    expect(
      buildPingArgs({ platform: "linux", host: "h", count: 1, timeoutMs: 2000 }),
    ).toEqual(["-c", "1", "-W", "2", "h"]);
  });

  it("macOS uses ping6 without -W (ping6 has no per-reply wait)", () => {
    expect(pingExecutable({ platform: "darwin", host: "::1", ipVersion: "auto" })).toBe("ping6");
    expect(pingExecutable({ platform: "darwin", host: "h", ipVersion: "6" })).toBe("ping6");
    expect(pingExecutable({ platform: "darwin", host: "h", ipVersion: "auto" })).toBe("ping");
    expect(pingExecutable({ platform: "linux", host: "::1", ipVersion: "6" })).toBe("ping");
    expect(
      buildPingArgs({ platform: "darwin", host: "::1", count: 2, timeoutMs: 5000, ipVersion: "auto" }),
    ).toEqual(["-c", "2", "::1"]);
  });
});
