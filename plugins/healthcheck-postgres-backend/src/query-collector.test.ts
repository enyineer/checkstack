import { describe, expect, it, mock } from "bun:test";
import { QueryCollector, type QueryConfig } from "./query-collector";
import type { PostgresTransportClient } from "./transport-client";

describe("QueryCollector", () => {
  const createMockClient = (
    response: {
      rowCount?: number;
      error?: string;
    } = {},
  ): PostgresTransportClient => ({
    exec: mock(() =>
      Promise.resolve({
        rowCount: response.rowCount ?? 1,
        error: response.error,
      }),
    ),
  });

  describe("execute", () => {
    it("should execute query successfully", async () => {
      const collector = new QueryCollector();
      const client = createMockClient({ rowCount: 10 });

      const result = await collector.execute({
        config: { query: "SELECT * FROM users" },
        client,
        pluginId: "test",
      });

      expect(result.result.rowCount).toBe(10);
      expect(result.result.success).toBe(true);
      expect(result.result.executionTimeMs).toBeGreaterThanOrEqual(0);
      expect(result.error).toBeUndefined();
    });

    it("should return error for failed query", async () => {
      const collector = new QueryCollector();
      const client = createMockClient({ error: "Relation does not exist" });

      const result = await collector.execute({
        config: { query: "SELECT * FROM nonexistent" },
        client,
        pluginId: "test",
      });

      expect(result.result.success).toBe(false);
      expect(result.error).toBe("Relation does not exist");
    });

    it("should pass query to client", async () => {
      const collector = new QueryCollector();
      const client = createMockClient();

      await collector.execute({
        config: { query: "SELECT COUNT(*) FROM orders" },
        client,
        pluginId: "test",
      });

      expect(client.exec).toHaveBeenCalledWith({
        query: "SELECT COUNT(*) FROM orders",
      });
    });
  });

  describe("mergeResult", () => {
    it("should calculate average execution time and success rate", () => {
      const collector = new QueryCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: { rowCount: 1, executionTimeMs: 50, success: true },
        },
        {
          id: "2",
          status: "healthy" as const,
          latencyMs: 15,
          checkId: "c1",
          timestamp: new Date(),
          metadata: { rowCount: 5, executionTimeMs: 100, success: true },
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

      expect(aggregated.avgExecutionTimeMs.avg).toBe(75);
      expect(aggregated.successRate.rate).toBe(100);
    });

    it("should calculate success rate correctly", () => {
      const collector = new QueryCollector();
      const runs = [
        {
          id: "1",
          status: "healthy" as const,
          latencyMs: 10,
          checkId: "c1",
          timestamp: new Date(),
          metadata: { rowCount: 1, executionTimeMs: 50, success: true },
        },
        {
          id: "2",
          status: "unhealthy" as const,
          latencyMs: 15,
          checkId: "c1",
          timestamp: new Date(),
          metadata: { rowCount: 0, executionTimeMs: 100, success: false },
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

      expect(aggregated.successRate.rate).toBe(50);
    });
  });

  describe("metadata", () => {
    it("should have correct static properties", () => {
      const collector = new QueryCollector();

      expect(collector.id).toBe("query");
      expect(collector.label).toBe("SQL query");
      expect(collector.allowMultiple).toBe(true);
      expect(collector.supportedPlugins).toHaveLength(1);
    });
  });
});
