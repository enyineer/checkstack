import { describe, expect, it, mock } from "bun:test";
import {
  MysqlHealthCheckStrategy,
  DbClient,
  buildMysqlSslOptions,
} from "./strategy";

describe("MysqlHealthCheckStrategy", () => {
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

  describe("buildMysqlSslOptions", () => {
    it("is off by default (stored configs keep plain connections)", () => {
      expect(buildMysqlSslOptions({})).toBeUndefined();
      expect(
        buildMysqlSslOptions({ ssl: false, sslRejectUnauthorized: true }),
      ).toBeUndefined();
    });

    it("defaults to non-verifying TLS when ssl is on, mirroring postgres", () => {
      expect(buildMysqlSslOptions({ ssl: true })).toEqual({
        rejectUnauthorized: false,
      });
    });

    it("enables verification and a custom CA when configured", () => {
      expect(
        buildMysqlSslOptions({
          ssl: true,
          sslRejectUnauthorized: true,
          sslCa: " PEM ",
        }),
      ).toEqual({ rejectUnauthorized: true, ca: "PEM" });
    });
  });

  describe("connection option mapping", () => {
    const base = {
      host: "localhost",
      port: 3306,
      database: "test",
      user: "root",
      password: "secret",
      timeout: 1234,
    };

    it("maps a stored config without the new fields to no SSL + timeouts", async () => {
      const mockClient = createMockClient();
      const strategy = new MysqlHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient(base);
      const call = (mockClient.connect as ReturnType<typeof mock>).mock
        .calls[0]?.[0] as Record<string, unknown>;
      expect(call.ssl).toBeUndefined();
      expect(call.connectTimeout).toBe(1234);
      expect(call.queryTimeout).toBe(1234);
      connected.close();
    });

    it("passes SSL options through when enabled", async () => {
      const mockClient = createMockClient();
      const strategy = new MysqlHealthCheckStrategy(mockClient);
      const connected = await strategy.createClient({
        ...base,
        ssl: true,
        sslRejectUnauthorized: true,
      });
      expect(mockClient.connect).toHaveBeenCalledWith(
        expect.objectContaining({ ssl: { rejectUnauthorized: true } }),
      );
      connected.close();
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
      const strategy = new MysqlHealthCheckStrategy(dbClient);
      const controller = new AbortController();
      const connected = await strategy.createClient(base, {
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
      const strategy = new MysqlHealthCheckStrategy(createMockClient());

      const connectedClient = await strategy.createClient({
        host: "localhost",
        port: 3306,
        database: "test",
        user: "root",
        password: "secret",
        timeout: 5000,
      });

      expect(connectedClient.client).toBeDefined();
      expect(connectedClient.client.exec).toBeDefined();
      expect(connectedClient.close).toBeDefined();

      connectedClient.close();
    });

    it("should throw for connection error", async () => {
      const strategy = new MysqlHealthCheckStrategy(
        createMockClient({ connectError: new Error("Connection refused") }),
      );

      await expect(
        strategy.createClient({
          host: "localhost",
          port: 3306,
          database: "test",
          user: "root",
          password: "secret",
          timeout: 5000,
        }),
      ).rejects.toThrow("Connection refused");
    });
  });

  describe("client.exec", () => {
    it("should execute query successfully", async () => {
      const strategy = new MysqlHealthCheckStrategy(createMockClient());
      const connectedClient = await strategy.createClient({
        host: "localhost",
        port: 3306,
        database: "test",
        user: "root",
        password: "secret",
        timeout: 5000,
      });

      const result = await connectedClient.client.exec({
        query: "SELECT 1",
      });

      expect(result.rowCount).toBe(1);

      connectedClient.close();
    });

    it("should return error for query error", async () => {
      const strategy = new MysqlHealthCheckStrategy(
        createMockClient({ queryError: new Error("Syntax error") }),
      );
      const connectedClient = await strategy.createClient({
        host: "localhost",
        port: 3306,
        database: "test",
        user: "root",
        password: "secret",
        timeout: 5000,
      });

      const result = await connectedClient.client.exec({
        query: "INVALID SQL",
      });

      expect(result.error).toContain("Syntax error");

      connectedClient.close();
    });

    it("should return custom row count", async () => {
      const strategy = new MysqlHealthCheckStrategy(
        createMockClient({ rowCount: 5 }),
      );
      const connectedClient = await strategy.createClient({
        host: "localhost",
        port: 3306,
        database: "test",
        user: "root",
        password: "secret",
        timeout: 5000,
      });

      const result = await connectedClient.client.exec({
        query: "SELECT * FROM users",
      });

      expect(result.rowCount).toBe(5);

      connectedClient.close();
    });
  });

  describe("mergeResult", () => {
    it("should calculate averages correctly", () => {
      const strategy = new MysqlHealthCheckStrategy();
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

      let aggregated = strategy.mergeResult(undefined, runs[0]);
      aggregated = strategy.mergeResult(aggregated, runs[1]);

      expect(aggregated.avgConnectionTime.avg).toBe(75);
      expect(aggregated.successRate.rate).toBe(100);
      expect(aggregated.errorCount.count).toBe(0);
    });

    it("should count errors", () => {
      const strategy = new MysqlHealthCheckStrategy();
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

      const aggregated = strategy.mergeResult(undefined, run);

      expect(aggregated.errorCount.count).toBe(1);
      expect(aggregated.successRate.rate).toBe(0);
    });
  });
});
