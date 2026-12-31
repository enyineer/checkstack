import { setOutboundTrustProvider } from "@checkstack/backend-api/host";
import { afterEach, describe, expect, it, mock } from "bun:test";
import tls from "node:tls";

import {
  PostgresHealthCheckStrategy,
  DbClient,
  buildPostgresSslOptions,
} from "./strategy";

describe("PostgresHealthCheckStrategy", () => {
  // Helper to create mock DB client
  const createMockClient = (
    config: {
      rowCount?: number;
      queryError?: Error;
      connectError?: Error;
    } = {},
  ): DbClient => ({
    connect: mock(() =>
      config.connectError
        ? Promise.reject(config.connectError)
        : Promise.resolve({
            query: mock(() =>
              config.queryError
                ? Promise.reject(config.queryError)
                : Promise.resolve({ rowCount: config.rowCount ?? 1 }),
            ),
            end: mock(() => Promise.resolve()),
          }),
    ),
  });

  describe("buildPostgresSslOptions", () => {
    it("returns undefined when SSL is off", () => {
      expect(
        buildPostgresSslOptions({ ssl: false, sslRejectUnauthorized: true }),
      ).toBeUndefined();
    });

    it("keeps the historical non-verifying SSL when only ssl is set", () => {
      expect(buildPostgresSslOptions({ ssl: true })).toEqual({
        rejectUnauthorized: false,
      });
    });

    it("enables verification and a custom CA when configured", () => {
      expect(
        buildPostgresSslOptions({
          ssl: true,
          sslRejectUnauthorized: true,
          sslCa: "  -----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----  ",
        }),
      ).toEqual({
        rejectUnauthorized: true,
        ca: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----",
      });
    });

    it("ignores a blank CA", () => {
      expect(
        buildPostgresSslOptions({
          ssl: true,
          sslRejectUnauthorized: true,
          sslCa: "  ",
        }),
      ).toEqual({ rejectUnauthorized: true });
    });
  });

  describe("connection option mapping", () => {
    const base = {
      host: "localhost",
      port: 5432,
      database: "test",
      user: "postgres",
      password: "secret",
      timeout: 4321,
    };

    it("maps a stored config without the new fields to the historical options plus timeouts", async () => {
      const mockClient = createMockClient();
      const strategy = new PostgresHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({ config: { ...base, ssl: true } });
      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          ssl: { rejectUnauthorized: false },
          connectionTimeoutMillis: 4321,
          statement_timeout: 4321,
          query_timeout: 4321,
        }),
      );
      connected.close();
    });

    it("passes verification + CA through when enabled", async () => {
      const mockClient = createMockClient();
      const strategy = new PostgresHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({ config: {
        ...base,
        ssl: true,
        sslRejectUnauthorized: true,
        sslCa: "PEM",
      } });
      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({
          ssl: { rejectUnauthorized: true, ca: "PEM" },
        }),
      );
      connected.close();
    });

    describe("Trust Checkstack's certificates", () => {
      const EXTRA = "-----BEGIN CERTIFICATE-----\nextra\n-----END CERTIFICATE-----";
      afterEach(() => setOutboundTrustProvider(undefined));

      const connectCa = async (
        extra: Record<string, unknown>,
      ): Promise<unknown> => {
        const mockClient = createMockClient();
        const strategy = new PostgresHealthCheckStrategy(mockClient);
        const connected = await strategy.createClient({ config: {
          ...base,
          ssl: true,
          sslRejectUnauthorized: true,
          ...extra,
        } });
        connected.close();
        const calls = (mockClient.connect as ReturnType<typeof mock>).mock.calls;
        const arg = calls[0]?.[0] as { ssl?: { ca?: unknown } };
        return arg.ssl?.ca;
      };

      it("on: includes the extra CA and the system roots", async () => {
        setOutboundTrustProvider(async () => [EXTRA]);
        const ca = await connectCa({ trustCheckstackCertificates: true });
        expect(ca).toEqual([...tls.rootCertificates, EXTRA]);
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

      it("merges with a custom CA", async () => {
        setOutboundTrustProvider(async () => [EXTRA]);
        const ca = await connectCa({ sslCa: "CUSTOM" });
        expect(ca).toEqual([...tls.rootCertificates, EXTRA, "CUSTOM"]);
      });

      it("falls back to system roots when the provider fails", async () => {
        setOutboundTrustProvider(async () => {
          throw new Error("boom");
        });
        expect(await connectCa({})).toBeUndefined();
      });
    });

    it("migrates v2 configs to trust Checkstack's certificates", async () => {
      const strategy = new PostgresHealthCheckStrategy(createMockClient());
      const migrated = await strategy.config.migrateRecord({
        version: 2,
        data: { host: "h", database: "d", user: "u", password: "p" },
      });
      expect(migrated.version).toBe(3);
      expect(migrated.data).toMatchObject({ trustCheckstackCertificates: true });
      const kept = await strategy.config.migrateRecord({
        version: 2,
        data: { trustCheckstackCertificates: false },
      });
      expect(kept.data).toMatchObject({ trustCheckstackCertificates: false });
    });

    it("closes the connection exactly once when the run is aborted", async () => {
      const end = mock(() => Promise.resolve());
      const dbClient: DbClient = {
        connect: mock(() =>
          Promise.resolve({
            query: mock(() => Promise.resolve({ rowCount: 1 })),
            end,
          }),
        ),
      };
      const strategy = new PostgresHealthCheckStrategy(dbClient);
      const controller = new AbortController();
      const connected = await strategy.createClient({
        config: base,
        signal: controller.signal,
      });
      controller.abort();
      expect(end).toHaveBeenCalledTimes(1);
      connected.close();
      expect(end).toHaveBeenCalledTimes(1);
    });
  });

  describe("createClient", () => {
    it("should return a connected client for successful connection", async () => {
      const strategy = new PostgresHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({ config: {
        host: "localhost",
        port: 5432,
        database: "test",
        user: "postgres",
        password: "secret",
        timeout: 5000,
      } });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();

      connectedClient.close();
    });

    it("should throw for connection error", async () => {
      const strategy = new PostgresHealthCheckStrategy(
        createMockClient({ connectError: new Error("Connection refused") }),
      );

      await expect(
        strategy.createClient({ config: {
          host: "localhost",
          port: 5432,
          database: "test",
          user: "postgres",
          password: "secret",
          timeout: 5000,
        } }),
      ).rejects.toThrow("Connection refused");
    });
  });

  describe("client.exec", () => {
    it("should execute query successfully", async () => {
      const strategy = new PostgresHealthCheckStrategy(createMockClient());
      const connectedClient = await strategy.createClient({ config: {
        host: "localhost",
        port: 5432,
        database: "test",
        user: "postgres",
        password: "secret",
        timeout: 5000,
      } });

      const result = await connectedClient.client.exec({
        query: "SELECT 1",
      });

      expect(result.rowCount).toBe(1);

      connectedClient.close();
    });

    it("should return error for query error", async () => {
      const strategy = new PostgresHealthCheckStrategy(
        createMockClient({ queryError: new Error("Syntax error") }),
      );
      const connectedClient = await strategy.createClient({ config: {
        host: "localhost",
        port: 5432,
        database: "test",
        user: "postgres",
        password: "secret",
        timeout: 5000,
      } });

      const result = await connectedClient.client.exec({
        query: "INVALID SQL",
      });

      expect(result.error).toContain("Syntax error");

      connectedClient.close();
    });

    it("should return custom row count", async () => {
      const strategy = new PostgresHealthCheckStrategy(
        createMockClient({ rowCount: 5 }),
      );
      const connectedClient = await strategy.createClient({ config: {
        host: "localhost",
        port: 5432,
        database: "test",
        user: "postgres",
        password: "secret",
        timeout: 5000,
      } });

      const result = await connectedClient.client.exec({
        query: "SELECT * FROM users",
      });

      expect(result.rowCount).toBe(5);

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly through incremental merging", () => {
      const strategy = new PostgresHealthCheckStrategy();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 100,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            connectionTimeMs: 50,
            rowCount: 1,
          },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 150,
          checkId: "c1",
          timestamp: new Date(),
          metadata: {
            connected: true,
            connectionTimeMs: 100,
            rowCount: 5,
          },
        },
      ];

      // Merge incrementally
      let aggregated = strategy.mergeResult({ existing: undefined, run: runs[0] });
      aggregated = strategy.mergeResult({ existing: aggregated, run: runs[1] });

      expect(aggregated.avgConnectionTime.avg).toBe(75);
      expect(aggregated.successRate.rate).toBe(100);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors", () => {
      const strategy = new PostgresHealthCheckStrategy();
      const run = {
        id: "1",
        status: "unhealthy" as const,
        latencyMs: 100,
        checkId: "c1",
        timestamp: new Date(),
        metadata: {
          connected: false,
          connectionTimeMs: 100,
          error: "Connection refused",
        },
      };

      const aggregated = strategy.mergeResult({ existing: undefined, run });

      expect(aggregated.errorCount.count).toBe(1);
      expect(aggregated.successRate.rate).toBe(0);
    });
  });
});
