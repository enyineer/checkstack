/**
 * Integration test (real Postgres) for the runs viewer's SERVER-SIDE verdict
 * and failing-rule filters (`getDetailedHistory`'s `verdictFilter` /
 * `failingRuleKey`, SQL in `run-verdict-filters.ts`): the filter runs in the
 * WHERE clause, so `total` counts only matching runs and pagination pages
 * through them (a client-side filter could only narrow the page in hand).
 *
 * The fixtures mirror the viewer's pure logic (`isTransportFailure`,
 * `runFailingRules` in healthcheck-frontend `run-viewer.logic.ts`): a v2 rule
 * failure, a `metadata.transport` failure, a `connected: false` failure, a
 * collector `_collectorError`, a pre-v2 `passed: false` outcome, an erroring
 * rule, a passing outcome with the same key, and healthy runs.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { UNRESTRICTED_READ_SCOPE } from "@checkstack/common";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = crypto.randomUUID();

const ruleFailure = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  field: "statusCode",
  operator: "equals",
  value: "200",
  passed: false,
  state: "fail",
  ruleId: `r-${key}`,
  ...extra,
});

const ruleResult = (outcomes: unknown[]) => ({
  metadata: { connected: true, collectors: { e1: { _collectorId: "x.y", _assertions: outcomes } } },
});

/** name -> [status, result]. Inserted oldest first in this order. */
const RUNS: Array<[string, HealthCheckStatus, Record<string, unknown>]> = [
  ["rule-k1", "unhealthy", ruleResult([ruleFailure("k1")])],
  ["transport-object", "unhealthy", { metadata: { connected: false, transport: { stage: "connect" } } }],
  ["rule-k2", "unhealthy", ruleResult([ruleFailure("k2")])],
  ["transport-collector", "unhealthy", { metadata: { connected: true, collectors: { e1: { _collectorError: "timeout" } } } }],
  ["rule-k1-again", "unhealthy", ruleResult([ruleFailure("k1"), ruleFailure("k2", { passed: true, state: "pass" })])],
  ["legacy-k1", "unhealthy", ruleResult([{ key: "k1", field: "x", operator: "equals", passed: false }])],
  ["error-k1", "unhealthy", ruleResult([ruleFailure("k1", { state: "error" })])],
  ["degraded-k1", "degraded", ruleResult([ruleFailure("k1", { severity: "degraded" })])],
  ["transport-connected-false", "unhealthy", { metadata: { connected: false } }],
  ["healthy-with-collector-error-text", "healthy", { metadata: { collectors: { e1: { _collectorError: "stale" } } } }],
  ["healthy", "healthy", { metadata: { connected: true } }],
  ["no-result", "unhealthy", {}],
];

let testDb: TestDb<typeof schema>;
let service: HealthCheckService;
const idByName = new Map<string, string>();
const nameById = new Map<string, string>();

async function query(input: {
  verdictFilter?: "failed" | "transport";
  failingRuleKey?: string;
  statusFilter?: HealthCheckStatus[];
  limit?: number;
  offset?: number;
}): Promise<{ names: string[]; total: number }> {
  const { runs, total } = await service.getDetailedHistory({
    configurationId: CONFIG_ID,
    sortOrder: "asc",
    limit: 100,
    ...input,
  });
  return { names: runs.map((run) => nameById.get(run.id) ?? run.id), total };
}

describe.skipIf(!isIntegrationEnabled())("runs viewer server-side filters (real Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new HealthCheckService(
      testDb.db,
      {} as unknown as HealthCheckRegistry,
      {} as unknown as CollectorRegistry,
    );
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'it', 'it', '{}', 60)`,
      [CONFIG_ID],
    );
    for (const [index, [name, status, result]] of RUNS.entries()) {
      const id = crypto.randomUUID();
      idByName.set(name, id);
      nameById.set(id, name);
      await testDb.pool.query(
        `INSERT INTO health_check_runs (id, configuration_id, system_id, status, result, timestamp)
         VALUES ($1, $2, 'sys-1', $3, $4::jsonb, $5)`,
        [id, CONFIG_ID, status, JSON.stringify(result), new Date(Date.UTC(2026, 0, 1, 0, index))],
      );
    }
  });

  afterAll(async () => {
    await testDb?.dispose();
  });

  it("Transport failure: only runs whose probe could not complete", async () => {
    expect(await query({ verdictFilter: "transport", statusFilter: ["unhealthy"] })).toEqual({
      names: ["transport-object", "transport-collector", "transport-connected-false"],
      total: 3,
    });
  });

  it("Failed: unhealthy runs that are not transport failures", async () => {
    expect(await query({ verdictFilter: "failed", statusFilter: ["unhealthy"] })).toEqual({
      names: ["rule-k1", "rule-k2", "rule-k1-again", "legacy-k1", "error-k1", "no-result"],
      total: 6,
    });
  });

  it("a failing rule: fail or error outcomes with that key (pre-v2 rows included)", async () => {
    expect(await query({ failingRuleKey: "k1" })).toEqual({
      names: ["rule-k1", "rule-k1-again", "legacy-k1", "error-k1", "degraded-k1"],
      total: 5,
    });
    // `k2` passed on rule-k1-again: that run does not match.
    expect(await query({ failingRuleKey: "k2" })).toEqual({ names: ["rule-k2"], total: 1 });
    expect(await query({ failingRuleKey: "nope" })).toEqual({ names: [], total: 0 });
  });

  it("paginates THROUGH the filter: total counts every match, pages hold only matches", async () => {
    const first = await query({ failingRuleKey: "k1", limit: 2, offset: 0 });
    const second = await query({ failingRuleKey: "k1", limit: 2, offset: 2 });
    const third = await query({ failingRuleKey: "k1", limit: 2, offset: 4 });
    expect(first).toEqual({ names: ["rule-k1", "rule-k1-again"], total: 5 });
    expect(second).toEqual({ names: ["legacy-k1", "error-k1"], total: 5 });
    expect(third).toEqual({ names: ["degraded-k1"], total: 5 });
  });

  it("combines verdict and rule filters", async () => {
    expect(
      await query({ verdictFilter: "failed", failingRuleKey: "k1", statusFilter: ["unhealthy"] }),
    ).toEqual({ names: ["rule-k1", "rule-k1-again", "legacy-k1", "error-k1"], total: 4 });
    expect(await query({ verdictFilter: "transport", failingRuleKey: "k1" })).toEqual({
      names: [],
      total: 0,
    });
  });

  it("latestFailureOf: one run per check and system, the newest that did not pass", async () => {
    const other = crypto.randomUUID();
    await testDb.pool.query(
      `INSERT INTO health_check_runs (id, configuration_id, system_id, status, timestamp)
       VALUES ($1, $2, 'sys-2', 'degraded', $3)`,
      [other, CONFIG_ID, new Date(Date.UTC(2025, 11, 1))],
    );
    try {
      const { runs, total } = await service.getDetailedHistory({
        latestFailureOf: [
          { configurationId: CONFIG_ID, systemId: "sys-1" },
          { configurationId: CONFIG_ID, systemId: "sys-2" },
          { configurationId: crypto.randomUUID(), systemId: "sys-1" },
        ],
        sortOrder: "desc",
        limit: 100,
      });
      expect(runs.map((run) => nameById.get(run.id) ?? run.id)).toEqual(["no-result", other]);
      expect(total).toBe(2);
      const scoped = await service.getDetailedHistory({
        latestFailureOf: [{ configurationId: CONFIG_ID, systemId: "sys-1" }],
        access: [{ configuration: UNRESTRICTED_READ_SCOPE, system: { kind: "ids", ids: ["sys-2"] } }],
        sortOrder: "desc",
        limit: 100,
      });
      expect(scoped.runs).toEqual([]);
    } finally {
      await testDb.pool.query("DELETE FROM health_check_runs WHERE id = $1", [other]);
    }
  });
});
