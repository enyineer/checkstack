import { describe, test, expect } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  WidgetResolveContext,
  WidgetTypeDefinition,
  StatusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";
import { registerHealthcheckStatusWidgets } from "./widgets";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import type { StatusKind } from "@checkstack/common";

/**
 * Widget-level regression coverage for status-page environment filtering (the
 * gap that let the standalone uptime widget slip through). Exercises the four
 * health widgets directly against a mocked trusted rpcClient, asserting that a
 * published-environment set:
 *  - omits systems outside the selected environments from banner / systemHealth
 *    / groupStatus AND blanks the single-system uptime widget, and
 *  - folds the WHOLE-SYSTEM incident override into the env-scoped health rollup
 *    (a prod system whose prod checks are green but which is under an active
 *    incident-forced outage still reads as an outage on a prod-scoped page).
 */

/** Per-system per-environment CHECKS status, as getBulkSystemHealthMatrix returns. */
type MatrixEnvStatus = "healthy" | "degraded" | "unhealthy";

/** The window the last uptime read asked for. */
let lastRunStats: { startDate: Date; endDate: Date } | undefined;

interface MockData {
  /** environmentId -> member system ids (catalog env->systems mapping). */
  envSystems: Record<string, string[]>;
  /** systemId -> display name. */
  systemNames: Record<string, string>;
  /** systemId -> per-environment CHECKS status. */
  matrix: Record<string, Record<string, MatrixEnvStatus>>;
  /** systemId -> whole-system incident override status (folded, worst-wins). */
  overrides?: Record<string, MatrixEnvStatus>;
  /** systemId -> total uptime percent (for the uptime widget). */
  uptimePct?: Record<string, number>;
  /** catalog groupId -> member system ids. */
  groups?: Record<string, string[]>;
  /**
   * systemId -> its triage issues (scope + status). When set, the mocked
   * `triage.getIssues` answers; when absent the call fails.
   */
  issues?: Record<
    string,
    Array<{
      environmentId: string | null;
      status: StatusKind | null;
      /** An internal problem (a missed SLO). Issues count for visitors by default. */
      internal?: boolean;
    }>
  >;
  /** systemId -> the systems triage folds under it (affected by it, no group). */
  downstream?: Record<
    string,
    Array<{ systemId: string; status: StatusKind; visitorStatus?: StatusKind; since: null }>
  >;
  /** The sources triage could not read. */
  failedSources?: { forVisitors: string[]; other?: string[] };
  /** systemIds with an in-progress maintenance (the no-triage fallback). */
  maintenance?: string[];
}

function widgetsById(): Map<string, WidgetTypeDefinition> {
  const map = new Map<string, WidgetTypeDefinition>();
  const ext: StatusWidgetTypeExtensionPoint = {
    register: (def) => map.set(def.id, def),
  };
  registerHealthcheckStatusWidgets(ext);
  return map;
}

function makeCtx(args: {
  data: MockData;
  publishedEnvironmentIds?: string[];
}): WidgetResolveContext {
  const { data, publishedEnvironmentIds } = args;
  const memo = new Map<string, Promise<unknown>>();
  const api = {
    // catalog
    resolveEnvironments: async ({
      environmentIds,
    }: {
      environmentIds: string[];
    }) =>
      environmentIds.map((id) => ({
        id,
        name: id,
        description: null,
        systemIds: data.envSystems[id] ?? [],
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    listSystems: async () => ({
      systems: Object.entries(data.systemNames).map(([id, name]) => ({
        id,
        name,
      })),
    }),
    listGroups: async () =>
      Object.entries(data.groups ?? {}).map(([id, systemIds]) => ({
        id,
        name: id,
        systemIds,
      })),
    // maintenance
    getBulkMaintenancesForSystems: async () => ({
      maintenances: Object.fromEntries(
        (data.maintenance ?? []).map((id) => [id, [{ status: "in_progress" }]]),
      ),
    }),
    // triage (only when the scenario installs it)
    ...(data.issues
      ? {
          getIssues: async ({ systemIds }: { systemIds: string[] }) => ({
            failedSources: [
              ...(data.failedSources?.forVisitors ?? []),
              ...(data.failedSources?.other ?? []),
            ],
            failedSourcesForVisitors: data.failedSources?.forVisitors ?? [],
            groups: systemIds.flatMap((systemId) => {
              const issues = data.issues?.[systemId];
              return issues
                ? [{
                    systemId,
                    issues: issues.map(({ internal, ...issue }) => ({
                      ...issue,
                      ...(internal ? {} : { countsForVisitors: true }),
                    })),
                    downstream: data.downstream?.[systemId] ?? [],
                  }]
                : [];
            }),
          }),
        }
      : {}),
    // healthcheck
    getBulkSystemHealthMatrix: async ({ systemIds }: { systemIds: string[] }) => {
      const statuses: Record<
        string,
        {
          status: MatrixEnvStatus;
          checkStatuses: never[];
          environments: Record<
            string,
            { status: MatrixEnvStatus; checkStatuses: never[] }
          >;
        }
      > = {};
      for (const id of systemIds) {
        const envs = data.matrix[id];
        if (!envs) continue;
        statuses[id] = {
          status: "healthy",
          checkStatuses: [],
          environments: Object.fromEntries(
            Object.entries(envs).map(([env, status]) => [
              env,
              { status, checkStatuses: [] },
            ]),
          ),
        };
      }
      return { statuses };
    },
    getBulkSystemHealthStatus: async ({ systemIds }: { systemIds: string[] }) => {
      const statuses: Record<
        string,
        {
          status: MatrixEnvStatus;
          evaluatedAt: Date;
          checkStatuses: never[];
          override?: { status: MatrixEnvStatus; source: string; reason: string };
        }
      > = {};
      for (const id of systemIds) {
        const override = data.overrides?.[id];
        statuses[id] = {
          status: "healthy",
          evaluatedAt: new Date(),
          checkStatuses: [],
          ...(override
            ? { override: { status: override, source: "incident", reason: "x" } }
            : {}),
        };
      }
      return { statuses };
    },
    getBulkRunStats: async ({ systemIds }: { systemIds: string[] }) => ({
      stats: Object.fromEntries(
        systemIds.map((id) => [
          id,
          { total: { runCount: 10, uptimePct: data.uptimePct?.[id] ?? 100 } },
        ]),
      ),
    }),
    getRunStats: async (input: {
      systemId: string;
      startDate: Date;
      endDate: Date;
    }) => {
      const { systemId } = input;
      lastRunStats = input;
      const pct = data.uptimePct?.[systemId] ?? 100;
      return {
        window: { start: "2026-07-01T00:00:00Z", end: "2026-07-02T00:00:00Z" },
        bucketIntervalSeconds: 86_400,
        total: {
          runCount: 10,
          healthy: 10,
          degraded: 0,
          unhealthy: 0,
          uptimePct: pct,
        },
        buckets: [
          {
            start: "2026-07-01T00:00:00Z",
            end: "2026-07-02T00:00:00Z",
            runCount: 10,
            healthy: 10,
            degraded: 0,
            unhealthy: 0,
            uptimePct: pct,
          },
        ],
      };
    },
  };
  return {
    rpcClient: stubRpcClient({ forPlugin: () => api }),
    cache: <T,>({
      key,
      loader,
    }: {
      key: string;
      loader: () => Promise<T>;
    }): Promise<T> => {
      const existing = memo.get(key);
      if (existing) return existing as Promise<T>;
      const created = loader();
      memo.set(key, created);
      return created;
    },
    locale: "en",
    now: new Date(),
    publishedEnvironmentIds,
  };
}

// prod-sys: prod only (checks healthy, but under an active incident override).
// stage-sys: staging only (checks unhealthy).
// both-sys: prod + staging (prod healthy, staging unhealthy).
const DATA: MockData = {
  issues: {},
  envSystems: {
    prod: ["prod-sys", "both-sys"],
    stage: ["stage-sys", "both-sys"],
  },
  systemNames: {
    "prod-sys": "Prod System",
    "stage-sys": "Stage System",
    "both-sys": "Both System",
  },
  matrix: {
    "prod-sys": { prod: "healthy" },
    "stage-sys": { stage: "unhealthy" },
    "both-sys": { prod: "healthy", stage: "unhealthy" },
  },
  overrides: { "prod-sys": "unhealthy" }, // whole-system incident-forced outage
  uptimePct: { "prod-sys": 99, "stage-sys": 50, "both-sys": 88 },
  groups: { g1: ["prod-sys", "stage-sys"] },
};

describe("health widgets — environment filtering (E3 regression)", () => {
  const publishedEnvironmentIds = ["prod"];

  test("systemHealth omits staging-only systems and folds the whole-system override", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds });
    const result = (await widget.resolvePublic({
      config: {
        items: [
          { systemId: "prod-sys" },
          { systemId: "stage-sys" },
          { systemId: "both-sys" },
        ],
      },
      ctx,
    })) as { systems: Array<{ label: string; status: string }> };
    // stage-sys is dropped; prod-sys shows the incident override (major_outage)
    // even though its prod checks are healthy; both-sys shows its prod checks.
    expect(result.systems).toEqual([
      { label: "Prod System", status: "major_outage" },
      { label: "Both System", status: "operational" },
    ]);
  });

  test("banner rolls up only env-visible systems, override included", async () => {
    const widget = widgetsById().get("banner")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds });
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys", "stage-sys", "both-sys"] },
      ctx,
    })) as { status: string };
    // Visible = {prod-sys (major via override), both-sys (operational)} ->
    // some-but-not-all down = partial_outage. stage-sys never counted.
    expect(result.status).toBe("partial_outage");
  });

  test("groupStatus drops group members outside the published environments", async () => {
    const widget = widgetsById().get("groupStatus")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds });
    const result = (await widget.resolvePublic({
      config: { groupId: "g1" },
      ctx,
    })) as { systems: Array<{ label: string; status: string }>; status: string };
    // g1 = [prod-sys, stage-sys]; only prod-sys is in prod. Its override lifts
    // it to major_outage; stage-sys is omitted entirely.
    expect(result.systems).toEqual([
      { label: "Prod System", status: "major_outage" },
    ]);
    expect(result.status).toBe("major_outage");
  });

  test("uptime widget is blanked for a system outside the published environments", async () => {
    const widget = widgetsById().get("uptime")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds });
    const result = (await widget.resolvePublic({
      config: { systemId: "stage-sys", days: 30 },
      ctx,
    })) as { label: string; uptimePct: number; bars: unknown[] };
    // Out of scope -> blank empty-state DTO (no bars, no misleading percent).
    expect(result.bars).toEqual([]);
    expect(result.uptimePct).toBe(0);
  });

  test("uptime widget renders normally for an in-scope system", async () => {
    const widget = widgetsById().get("uptime")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds });
    const result = (await widget.resolvePublic({
      config: { systemId: "prod-sys", days: 30 },
      ctx,
    })) as { label: string; uptimePct: number; bars: unknown[] };
    expect(result.label).toBe("Prod System");
    expect(result.bars.length).toBe(1);
    expect(result.uptimePct).toBe(99);
  });
});

describe("health widgets — no environment filter (unchanged behavior)", () => {
  test("systemHealth keeps every system and uses the folded cross-env status", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({ data: DATA }); // no publishedEnvironmentIds
    const result = (await widget.resolvePublic({
      config: {
        items: [{ systemId: "prod-sys" }, { systemId: "stage-sys" }],
      },
      ctx,
    })) as { systems: Array<{ label: string; status: string }> };
    // All-env path reads getBulkSystemHealthStatus.status (healthy in the mock)
    // for both systems; no system is dropped.
    expect(result.systems).toEqual([
      { label: "Prod System", status: "operational" },
      { label: "Stage System", status: "operational" },
    ]);
  });

  test("uptime widget is never blanked when no environment filter is set", async () => {
    const widget = widgetsById().get("uptime")!;
    const ctx = makeCtx({ data: DATA });
    const result = (await widget.resolvePublic({
      config: { systemId: "stage-sys", days: 30 },
      ctx,
    })) as { bars: unknown[]; uptimePct: number };
    expect(result.bars.length).toBe(1);
    expect(result.uptimePct).toBe(50);
  });
});

/**
 * Send-time SCOPING regression: the subscriber fan-out only surfaces a HEALTH
 * notification through a health widget, and only for the systems the widget
 * CURRENTLY shows (its configured systems ∩ the page's published environments).
 * Each health widget must therefore declare `subscriptionCategory: { id: "health" }` and
 * a `resolveScopedSystems` that matches what `resolvePublic` renders.
 */
describe("health widgets — resolveScopedSystems (send-time scoping)", () => {
  test("every health widget is tagged with the 'health' subscription category", () => {
    const widgets = widgetsById();
    for (const id of ["banner", "systemHealth", "groupStatus", "uptime"]) {
      expect(widgets.get(id)!.subscriptionCategory?.id).toBe("health");
    }
  });

  const scoped = ["prod"];

  test("banner scopes its systems to the published environments", async () => {
    const widget = widgetsById().get("banner")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds: scoped });
    const set = await widget.resolveScopedSystems!({
      config: { systemIds: ["prod-sys", "stage-sys", "both-sys"] },
      ctx,
    });
    expect([...set].toSorted()).toEqual(["both-sys", "prod-sys"]);
  });

  test("systemHealth scopes to env and applies per-row label overrides in the detailed list", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds: scoped });
    const config = {
      items: [
        { systemId: "prod-sys", label: "PROD!" },
        { systemId: "stage-sys" },
        { systemId: "both-sys" },
      ],
    };
    const set = await widget.resolveScopedSystems!({ config, ctx });
    expect([...set].toSorted()).toEqual(["both-sys", "prod-sys"]);
    const detailed = await widget.resolveScopedSystemsDetailed!({ config, ctx });
    expect(detailed).toEqual([
      { id: "prod-sys", name: "PROD!" }, // label override wins over catalog name
      { id: "both-sys", name: "Both System" },
    ]);
  });

  test("groupStatus scopes its expanded members to the published environments", async () => {
    const widget = widgetsById().get("groupStatus")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds: scoped });
    const set = await widget.resolveScopedSystems!({
      config: { groupId: "g1" },
      ctx,
    });
    expect([...set]).toEqual(["prod-sys"]); // g1 = [prod-sys, stage-sys]; prod only
  });

  test("uptime scopes to its single system, emptying when it is out of scope", async () => {
    const widget = widgetsById().get("uptime")!;
    const ctx = makeCtx({ data: DATA, publishedEnvironmentIds: scoped });
    expect([
      ...(await widget.resolveScopedSystems!({
        config: { systemId: "prod-sys", days: 30 },
        ctx,
      })),
    ]).toEqual(["prod-sys"]);
    expect([
      ...(await widget.resolveScopedSystems!({
        config: { systemId: "stage-sys", days: 30 },
        ctx,
      })),
    ]).toEqual([]);
  });

  test("no environment filter surfaces every configured system", async () => {
    const widget = widgetsById().get("banner")!;
    const ctx = makeCtx({ data: DATA }); // all environments
    const set = await widget.resolveScopedSystems!({
      config: { systemIds: ["prod-sys", "stage-sys", "both-sys"] },
      ctx,
    });
    expect([...set].toSorted()).toEqual(["both-sys", "prod-sys", "stage-sys"]);
  });
});

/**
 * Critic regression: the public page said "All systems operational" during an
 * open major incident, and showed a system Operational while the app showed it
 * Down. The health widgets now resolve every system by the app's ONE status
 * rule (triage verdict + measured health), so the public page agrees with
 * Home and the Systems list.
 */
describe("health widgets — the app's one status rule", () => {
  // Checks are green for every system (the mocked bulk status is healthy).
  const ISSUE_DATA: MockData = {
    ...DATA,
    overrides: {},
    issues: {
      // An open major incident (no status override): degraded in the app.
      "prod-sys": [{ environmentId: null, status: "degraded" }],
      // A failing check / critical incident: down in the app.
      "stage-sys": [{ environmentId: null, status: "down" }],
      // A minor incident: neutral, the system stays up.
      "both-sys": [{ environmentId: null, status: null }],
    },
  };

  test("systemHealth shows the triage verdict, not only the checks", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({ data: ISSUE_DATA });
    const result = (await widget.resolvePublic({
      config: {
        items: [
          { systemId: "prod-sys" },
          { systemId: "stage-sys" },
          { systemId: "both-sys" },
        ],
      },
      ctx,
    })) as { systems: Array<{ label: string; status: string }> };
    expect(result.systems).toEqual([
      { label: "Prod System", status: "degraded" },
      { label: "Stage System", status: "major_outage" },
      { label: "Both System", status: "operational" },
    ]);
  });

  test("shows a system that is only affected by another one, never as operational", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({
      data: {
        ...ISSUE_DATA,
        issues: { "stage-sys": [{ environmentId: null, status: "down" }] },
        downstream: {
          "stage-sys": [
            { systemId: "prod-sys", status: "down", visitorStatus: "down", since: null },
          ],
        },
      },
    });
    const both = (await widget.resolvePublic({
      config: { items: [{ systemId: "prod-sys" }, { systemId: "stage-sys" }] },
      ctx,
    })) as { systems: Array<{ status: string }> };
    expect(both.systems.map((s) => s.status)).toEqual(["major_outage", "major_outage"]);
  });

  test("a missed SLO alone does not change what visitors see, a failing check next to it does", async () => {
    const missedSlo = { environmentId: null, status: "degraded" as const, internal: true };
    const ctx = makeCtx({
      data: {
        ...ISSUE_DATA,
        issues: {
          "prod-sys": [missedSlo],
          "stage-sys": [missedSlo, { environmentId: null, status: "down" }],
        },
        // Folded under another system by a kind that does not count for visitors.
        downstream: { "stage-sys": [{ systemId: "both-sys", status: "degraded", since: null }] },
      },
    });
    const systems = (await widgetsById().get("systemHealth")!.resolvePublic({
      config: {
        items: [{ systemId: "prod-sys" }, { systemId: "stage-sys" }, { systemId: "both-sys" }],
      },
      ctx,
    })) as { systems: Array<{ status: string }> };
    expect(systems.systems.map((s) => s.status)).toEqual([
      "operational",
      "major_outage",
      "operational",
    ]);
    const banner = (await widgetsById().get("banner")!.resolvePublic({
      config: { systemIds: ["prod-sys"] },
      ctx,
    })) as { status: string };
    expect(banner.status).toBe("operational");
  });

  test("the banner never reads operational during an open major incident", async () => {
    const widget = widgetsById().get("banner")!;
    const ctx = makeCtx({ data: ISSUE_DATA });
    const result = (await widget.resolvePublic({
      config: { systemIds: ["prod-sys", "both-sys"] },
      ctx,
    })) as { status: string; title: string };
    expect(result.status).toBe("degraded");
    expect(result.title).not.toBe("All systems operational");
  });

  test("an issue of an unpublished environment does not darken the page", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({
      data: {
        ...ISSUE_DATA,
        issues: { "both-sys": [{ environmentId: "stage", status: "down" }] },
      },
      publishedEnvironmentIds: ["prod"],
    });
    const result = (await widget.resolvePublic({
      config: { items: [{ systemId: "both-sys" }] },
      ctx,
    })) as { systems: Array<{ status: string }> };
    expect(result.systems.map((s) => s.status)).toEqual(["operational"]);
  });

  test("without triage only a known problem or maintenance is shown, never operational", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const ctx = makeCtx({
      data: { ...DATA, issues: undefined, overrides: {}, maintenance: ["prod-sys"] },
    });
    const result = (await widget.resolvePublic({
      config: { items: [{ systemId: "prod-sys" }, { systemId: "both-sys" }] },
      ctx,
    })) as { systems: Array<{ status: string }> };
    expect(result.systems.map((s) => s.status)).toEqual([
      "maintenance",
      "unknown",
    ]);
  });

  test("a system is not called operational while its incidents cannot be read", async () => {
    const statusesWith = async (failedSources: MockData["failedSources"]) => {
      const ctx = makeCtx({
        data: {
          ...ISSUE_DATA,
          issues: { "prod-sys": [{ environmentId: null, status: "degraded" }] },
          failedSources,
        },
      });
      const systemIds = ["prod-sys", "both-sys"];
      const rows = (await widgetsById().get("systemHealth")!.resolvePublic({
        config: { items: systemIds.map((systemId) => ({ systemId })) },
        ctx,
      })) as { systems: Array<{ status: string }> };
      const banner = (await widgetsById().get("banner")!.resolvePublic({
        config: { systemIds: ["both-sys"] },
        ctx,
      })) as { status: string };
      return [...rows.systems.map((system) => system.status), banner.status];
    };
    expect(await statusesWith({ forVisitors: ["incident.issues"] })).toEqual([
      "degraded",
      "unknown",
      "unknown",
    ]);
    // An internal source does not change what visitors see, so its failure neither.
    expect(await statusesWith({ forVisitors: [], other: ["slo.issues"] })).toEqual([
      "degraded",
      "operational",
      "operational",
    ]);
  });
});

describe("health widgets - what a visitor may read", () => {
  const GONE = "3f2c9d1e-gone";
  const data: MockData = {
    ...DATA,
    overrides: {},
    groups: { g1: ["prod-sys", GONE], g2: ["prod-sys", "stage-sys"] },
    issues: { "stage-sys": [{ environmentId: null, status: "down" }] },
  };
  const configs = {
    banner: { systemIds: ["prod-sys", GONE] },
    systemHealth: { items: [{ systemId: "prod-sys" }, { systemId: GONE }] },
    groupStatus: { groupId: "g1" },
    uptime: { systemId: GONE, days: 30 },
  };

  for (const [id, config] of Object.entries(configs)) {
    test(`${id} never shows the id of a system without a name`, async () => {
      const widget = widgetsById().get(id)!;
      const shown = await widget.resolvePublic({ config, ctx: makeCtx({ data }) });
      expect(JSON.stringify(shown)).not.toContain(GONE);
      // The subscribe form offers it by id, so it must have a name of its own.
      const offered = await widget.resolveScopedSystemsDetailed!({
        config,
        ctx: makeCtx({ data }),
      });
      expect(offered.every((system) => system.name !== system.id)).toBe(true);
    });
  }

  test("a group is only down when every member is down", async () => {
    const widget = widgetsById().get("groupStatus")!;
    const result = (await widget.resolvePublic({
      config: { groupId: "g2" },
      ctx: makeCtx({ data }),
    })) as { status: string };
    expect(result.status).toBe("partial_outage");
  });

  test("the uptime next to a system says how many days it covers", async () => {
    const widget = widgetsById().get("systemHealth")!;
    const config = { items: [{ systemId: "prod-sys" }], showUptime: true };
    expect(await widget.resolvePublic({ config, ctx: makeCtx({ data }) })).toEqual({
      systems: [{ label: "Prod System", status: "operational", uptimePct: 99 }],
      uptimeDays: 30,
    });
  });

  test("the uptime block carries the status of right now next to its history", async () => {
    // 50 % today is a red bar; the system itself is up again.
    const widget = widgetsById().get("uptime")!;
    const result = (await widget.resolvePublic({
      config: { systemId: "both-sys", days: 30 },
      ctx: makeCtx({ data: { ...data, uptimePct: { "both-sys": 50 } } }),
    })) as { currentStatus: string; bars: Array<{ status: string }> };
    expect(result.bars.at(-1)?.status).toBe("major_outage");
    expect(result.currentStatus).toBe("operational");
  });
});

describe("the days of the uptime block", () => {
  test("are whole UTC days that end with today", async () => {
    await widgetsById()
      .get("uptime")!
      .resolvePublic({
        config: { systemId: "prod-sys", days: 7 },
        ctx: { ...makeCtx({ data: DATA }), now: new Date("2026-12-24T09:39:00Z") },
      });
    expect(lastRunStats?.startDate.toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(lastRunStats?.endDate.toISOString()).toBe("2026-12-25T00:00:00.000Z");
  });
});

// The renderers ship in healthcheck-frontend's lean public remote. The
// custom-domain bundle loads no plugin, so a health widget that does not name
// that remote renders nothing on a published page.
describe("health widgets - public renderer remote", () => {
  test("every health widget declares the healthcheck frontend remote", () => {
    const widgets = [...widgetsById().values()];
    expect(widgets.map((w) => w.id).toSorted()).toEqual([
      "banner",
      "groupStatus",
      "systemHealth",
      "uptime",
    ]);
    for (const widget of widgets) {
      expect(widget.rendererRemote).toBe("@checkstack/healthcheck-frontend");
    }
  });
});
