import { withEmptyStatusTables } from "./empty-status-tables";
import { describe, it, expect, mock, afterEach } from "bun:test";
import { stubRunReads } from "./run-reads-stub";
import { withTransactionMock } from "@checkstack/test-utils-backend";
import { HealthCheckService } from "./service";

/**
 * Regression: `getSystemHealthStatus` batches its 1 (associations) + N
 * (per-check run window) reads into ONE scoped transaction (see
 * `withScopedTransaction`), so the whole read fan-out pays a single
 * BEGIN/SET LOCAL/COMMIT and holds one connection instead of 1+N standalone
 * scoped queries. This pins that the reads run inside `db.transaction(...)`
 * (exactly once per call), independent of how many checks a system has.
 */
describe("HealthCheckService.getSystemHealthStatus - read batching", () => {
  afterEach(() => {
    mock.restore();
  });

  function createMockDb(configCount: number) {
    const associations = Array.from({ length: configCount }, (_, i) => ({
      configurationId: `config-${i}`,
      configName: `Check ${i}`,
      enabled: true,
      paused: false,
      stateThresholds: null,
      // All-environments selector; each check has only the env-less slice below.
      environmentIds: null,
    }));
    const assocWhere = mock(() => Promise.resolve(associations));
    const assocInnerJoin = Object.assign(Promise.resolve([]), {
      where: assocWhere,
    });
    const assocFrom = Object.assign(Promise.resolve([]), {
      innerJoin: mock(() => assocInnerJoin),
    });

    // Each check has one env-less slice with one healthy run.
    stubRunReads({
      slicesOf: () => [
        {
          environmentId: null,
          sourceId: null,
          runs: [{ status: "healthy", timestamp: new Date() }],
        },
      ],
    });

    const db = withEmptyStatusTables(withTransactionMock({
      select: mock(() => ({ from: mock(() => assocFrom) })),
      insert: mock(() => ({ values: mock(() => Promise.resolve()) })),
      update: mock(() => ({
        set: mock(() => ({ where: mock(() => Promise.resolve()) })),
      })),
      delete: mock(() => ({ where: mock(() => Promise.resolve()) })),
      execute: mock(() => Promise.resolve()),
    }));
    return db;
  }

  it("wraps the associations + per-check reads in exactly ONE transaction", async () => {
    const mockDb = createMockDb(3);
    const service = new HealthCheckService(
      mockDb as never,
      { getStrategy: () => undefined } as never,
      {} as never,
    );

    const result = await service.getSystemHealthStatus("system-1");

    expect(result.status).toBe("healthy");
    expect(result.checkStatuses).toHaveLength(3);
    // One transaction covers all 1 + N reads (not one per query).
    const transaction = (mockDb as unknown as { transaction: ReturnType<typeof mock> })
      .transaction;
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("still opens exactly one transaction for a system with no checks", async () => {
    const mockDb = createMockDb(0);
    const service = new HealthCheckService(
      mockDb as never,
      { getStrategy: () => undefined } as never,
      {} as never,
    );

    const result = await service.getSystemHealthStatus("system-1");

    // `unknown`, not `healthy`: a system with no checks is unmeasured, and this
    // test is about transaction batching, not about inventing a status.
    expect(result.status).toBe("unknown");
    expect(result.checkStatuses).toHaveLength(0);
    const transaction = (mockDb as unknown as { transaction: ReturnType<typeof mock> })
      .transaction;
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
