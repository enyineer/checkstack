/**
 * Integration test (real Postgres): what the system hub's health-check entries
 * show a caller who may see only some of a system's checks. The status of the
 * system counts every check; whatever names a check is limited to the visible
 * ones, BEFORE the limit is applied.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AuthUser } from "@checkstack/backend-api";
import type { SystemHubReadContext } from "@checkstack/catalog-backend-api";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createHealthcheckHubContributor } from "./contributor";
import type { OverviewCheck } from "./situation.logic";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);
const PUBLIC = crypto.randomUUID();
const PRIVATE = crypto.randomUUID();
const DELETED = crypto.randomUUID();
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

const viewer: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["healthcheck.healthcheck.status.read"],
};
const service: AuthUser = { type: "service", pluginId: "ai" };
const auth: SystemHubReadContext["auth"] = {
  getAnonymousAccessRules: async () => [],
  filterPublicObjectIds: async () => [],
  listAccessibleObjectIds: async ({ objectType, objectIds, hasGlobalAccess }) =>
    objectType === "healthcheck.healthcheck" && hasGlobalAccess
      ? objectIds.filter((id) => id !== PRIVATE)
      : [],
};

const check = (
  configurationId: string,
  configurationName: string,
  status: OverviewCheck["status"],
): OverviewCheck => ({
  configurationId,
  configurationName,
  enabled: true,
  paused: false,
  status,
  recentRuns: [],
  perEnvironment: [],
});

describe.skipIf(!isIntegrationEnabled())("health-check hub entries (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let hub: ReturnType<typeof createHealthcheckHubContributor>;
  let explained: string[] = [];

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    const { db } = testDb;
    hub = createHealthcheckHubContributor({
      db,
      getSystemHealthOverview: async () => ({
        checks: [
          check(PUBLIC, "Homepage", "healthy"),
          check(PRIVATE, "Fraud probe", "unhealthy"),
        ],
      }),
      explainRuns: async (runs) => {
        explained = runs.map((run) => run.configurationId);
        return [];
      },
    });
    await db.insert(schema.healthCheckConfigurations).values(
      [
        { id: PUBLIC, name: "Homepage" },
        { id: PRIVATE, name: "Fraud probe" },
      ].map((row) => ({ ...row, strategyId: "s", config: {}, intervalSeconds: 60 })),
    );
    await db.insert(schema.systemHealthChecks).values(
      [PUBLIC, PRIVATE].map((configurationId) => ({ systemId: "sys", configurationId })),
    );
    await db.insert(schema.healthCheckRuns).values({
      systemId: "sys",
      configurationId: PRIVATE,
      status: "unhealthy",
      result: {},
    });
    await db.insert(schema.healthCheckStateTransitions).values([
      { systemId: "sys", configurationId: PUBLIC, toStatus: "degraded", transitionedAt: at(1) },
      ...[10, 11, 12].map((minute) => ({
        systemId: "sys",
        configurationId: PRIVATE,
        toStatus: "unhealthy" as const,
        transitionedAt: at(minute),
      })),
    ]);
    const change = {
      action: "updated" as const,
      source: "api" as const,
      actor: "Ada",
      changes: [],
    };
    await db.insert(schema.healthCheckConfigChanges).values([
      { ...change, configurationId: PUBLIC, configurationName: "Homepage", createdAt: at(2) },
      { ...change, configurationId: PRIVATE, configurationName: "Fraud probe", createdAt: at(13) },
      {
        ...change,
        action: "assigned",
        systemId: "sys",
        configurationId: PRIVATE,
        configurationName: "Fraud probe",
        createdAt: at(14),
      },
      {
        ...change,
        action: "deleted",
        systemId: "sys",
        configurationId: DELETED,
        configurationName: "Old probe",
        createdAt: at(3),
      },
    ]);
  });
  afterAll(async () => testDb?.dispose());

  const activityOf = async ({ user, limit }: { user: AuthUser | undefined; limit: number }) => {
    const result = await hub.readActivity?.({
      systemId: "sys",
      user,
      auth,
      before: at(59),
      limit,
    });
    return result?.accessible ? result.value.map((item) => item.title) : undefined;
  };

  it("counts every check for the status and names only the visible ones", async () => {
    const read = async (user: AuthUser) => {
      const result = await hub.readSituation?.({
        systemId: "sys",
        environmentId: null,
        user,
        auth,
      });
      if (!result?.accessible) throw new Error("not accessible");
      return {
        status: result.value.status?.status,
        failing: result.value.failing?.map((item) => item.name),
      };
    };
    expect(await read(viewer)).toEqual({ status: "down", failing: [] });
    expect(explained).toEqual([]);
    expect(await read(service)).toEqual({ status: "down", failing: ["Fraud probe"] });
    expect(explained).toEqual([PRIVATE]);
  });

  it("fills the page with older visible entries instead of cutting it short", async () => {
    expect(await activityOf({ user: viewer, limit: 2 })).toEqual([
      "Health check deleted: a check that no longer exists",
      "Health check updated: Homepage",
    ]);
    expect(await activityOf({ user: viewer, limit: 10 })).toHaveLength(3);
  });

  it("shows a trusted service everything and a visitor without the rule nothing", async () => {
    const all = await activityOf({ user: service, limit: 10 });
    expect(all).toHaveLength(8);
    expect(all).toContain("Health check deleted: Old probe");
    expect(await activityOf({ user: undefined, limit: 10 })).toEqual([]);
  });
});
