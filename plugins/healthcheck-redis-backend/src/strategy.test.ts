import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it, mock } from "bun:test";
import tls from "node:tls";

import {
  RedisHealthCheckStrategy,
  RedisClient,
  RedisConnection,
  buildRedisTlsOptions,
} from "./strategy";

describe("RedisHealthCheckStrategy", () => {
  // Helper to create mock Redis connection
  const createMockConnection = (
    config: {
      pingResponse?: string;
      infoResponse?: string;
      pingError?: Error;
    } = {},
  ): RedisConnection => ({
    ping: mock(() =>
      config.pingError
        ? Promise.reject(config.pingError)
        : Promise.resolve(config.pingResponse ?? "PONG"),
    ),
    info: mock(() =>
      Promise.resolve(
        config.infoResponse ?? "redis_version:7.0.0\r\nrole:master\r\n",
      ),
    ),
    get: mock(() => Promise.resolve(undefined)),
    quit: mock(() => Promise.resolve("OK")),
    disconnect: mock(() => {}),
  });

  // Helper to create mock Redis client
  const createMockClient = (
    config: {
      pingResponse?: string;
      infoResponse?: string;
      pingError?: Error;
      connectError?: Error;
    } = {},
  ): RedisClient => ({
    connect: mock(() =>
      config.connectError
        ? Promise.reject(config.connectError)
        : Promise.resolve(createMockConnection(config)),
    ),
  });

  describe("Trust Checkstack's certificates", () => {
    const EXTRA =
      "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----";
    afterEach(() => setOutboundTrustProvider(undefined));

    const connectCa = async (
      extra: Record<string, unknown>,
    ): Promise<unknown> => {
      const mockClient = createMockClient();
      const strategy = new RedisHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({
        config: {
          host: "redis.example.com",
          port: 6379,
          timeout: 5000,
          tls: true,
          ...extra,
        },
      });
      connected.close();
      const arg = (mockClient.connect as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as { ca?: unknown };
      return arg.ca;
    };

    it("on: includes the extra CA and the system roots", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await connectCa({ trustCheckstackCertificates: true })).toEqual([
        ...tls.rootCertificates,
        EXTRA,
      ]);
    });

    it("on by default when the field is absent", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await connectCa({})).toContain(EXTRA);
    });

    it("off: does not include the extra CA", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(
        await connectCa({ trustCheckstackCertificates: false }),
      ).toBeUndefined();
    });

    it("TLS off: no CA is resolved", async () => {
      setOutboundTrustProvider(async () => [EXTRA]);
      expect(await connectCa({ tls: false })).toBeUndefined();
    });

    it("falls back to system roots when the provider fails", async () => {
      setOutboundTrustProvider(async () => {
        throw new Error("boom");
      });
      expect(await connectCa({})).toBeUndefined();
    });

    it("maps the CA list to the ioredis tls option", () => {
      expect(buildRedisTlsOptions({ tls: false, ca: [EXTRA] })).toBeUndefined();
      expect(buildRedisTlsOptions({ tls: true })).toEqual({});
      expect(buildRedisTlsOptions({ tls: true, ca: [EXTRA] })).toEqual({
        ca: [EXTRA],
      });
    });

    it("migrates v2 configs to trust Checkstack's certificates", async () => {
      const strategy = new RedisHealthCheckStrategy(createMockClient());
      const migrated = await strategy.config.migrateRecord({
        version: 2,
        data: { host: "h" },
      });
      expect(migrated.version).toBe(3);
      expect(migrated.data).toMatchObject({
        trustCheckstackCertificates: true,
      });
      const kept = await strategy.config.migrateRecord({
        version: 2,
        data: { trustCheckstackCertificates: false },
      });
      expect(kept.data).toMatchObject({ trustCheckstackCertificates: false });
    });
  });

  describe("createClient", () => {
    it("should return a connected client for successful connection", async () => {
      const strategy = new RedisHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 6379,
          timeout: 5000,
        },
      });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();
      expect(connectedClient.timings?.connectMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should throw for connection error", async () => {
      const strategy = new RedisHealthCheckStrategy(
        createMockClient({ connectError: new Error("Connection refused") }),
      );

      await expect(
        strategy.createClient({
          config: {
            host: "localhost",
            port: 6379,
            timeout: 5000,
          },
        }),
      ).rejects.toThrow("Connection refused");
    });

    it("should connect with a concrete rendered host", async () => {
      const mockClient = createMockClient();
      const strategy = new RedisHealthCheckStrategy(mockClient);

      const connectedClient = await strategy.createClient({
        config: {
          host: "redis.prod.example.com",
          port: 6379,
          timeout: 5000,
        },
      });

      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({ host: "redis.prod.example.com" }),
      );

      connectedClient.close();
    });

    // A required templatable `host` that renders to empty (e.g.
    // `{{ environment.host }}` with no environment) is a config error - it must
    // fail as a transport failure, never attempt an empty connection.
    it("should throw when the rendered host is empty", async () => {
      const mockClient = createMockClient();
      const strategy = new RedisHealthCheckStrategy(mockClient);

      await expect(
        strategy.createClient({
          config: {
            host: "   ",
            port: 6379,
            timeout: 5000,
          },
        }),
      ).rejects.toThrow(/Rendered host is empty/);
      expect(mockClient.connect).not.toHaveBeenCalled();
    });
  });

  describe("client.exec", () => {
    it("should execute PING successfully", async () => {
      const strategy = new RedisHealthCheckStrategy(createMockClient());
      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 6379,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({ cmd: "PING" });

      expect(result.value).toBe("PONG");
      expect(connectedClient.timings?.processingMs).toBeGreaterThanOrEqual(0);

      connectedClient.close();
    });

    it("should return error for ping failure", async () => {
      const strategy = new RedisHealthCheckStrategy(
        createMockClient({ pingError: new Error("NOAUTH") }),
      );
      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 6379,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({ cmd: "PING" });

      expect(result.error).toContain("NOAUTH");

      connectedClient.close();
    });

    it("should return server info", async () => {
      const strategy = new RedisHealthCheckStrategy(createMockClient());
      const connectedClient = await strategy.createClient({
        config: {
          host: "localhost",
          port: 6379,
          timeout: 5000,
        },
      });

      const result = await connectedClient.client.exec({
        cmd: "INFO",
        args: ["server"],
      });

      expect(result.value).toContain("redis_version");

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const strategy = new RedisHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            connectionTimeMs: 5,
            pingSuccess: true,
            role: "master",
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 20,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            connectionTimeMs: 15,
            pingSuccess: true,
            role: "master",
          },
        },
      ];

      let aggregated = strategy.mergeResult({
        existing: undefined,
        run: runs[0],
      });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.avgConnectionTime.avg).toBe(10);
      expect(aggregated.successRate.rate).toBe(100);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors", () => {
      const strategy = new RedisHealthCheckStrategy();
      const run = {
        id: "1",
        status: "unhealthy" as const,
        latencyMs: 100,
        checkId: "c1",
        timestamp: new Date(),
        metadata: {
          connected: false,
          connectionTimeMs: 100,
          pingSuccess: false,
          error: "Connection refused",
        },
      };

      const aggregated = strategy.mergeResult({ existing: undefined, run });

      expect(aggregated.errorCount.count).toBe(1);
      expect(aggregated.successRate.rate).toBe(0);
    });
  });
});
