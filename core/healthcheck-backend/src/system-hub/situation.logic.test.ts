import { describe, expect, it } from "bun:test";
import {
  buildHealthcheckActivity,
  buildHealthcheckSituation,
  failingSince,
  type OverviewCheck,
} from "./situation.logic";

const t = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

function check(overrides: Partial<OverviewCheck> = {}): OverviewCheck {
  return {
    configurationId: "cfg-1",
    configurationName: "API",
    enabled: true,
    paused: false,
    status: "healthy",
    environmentIds: null,
    recentRuns: [],
    perEnvironment: [
      { environmentId: null, sourceId: null, status: "healthy" },
    ],
    ...overrides,
  };
}

describe("failingSince", () => {
  it("is the first run of the trailing failing streak", () => {
    expect(
      failingSince({
        check: check({
          recentRuns: [
            { status: "healthy", timestamp: t(1) },
            { status: "unhealthy", timestamp: t(2) },
            { status: "degraded", timestamp: t(3) },
          ],
        }),
      }),
    ).toEqual(t(2));
  });

  it("falls back to the last success when the whole window fails", () => {
    expect(
      failingSince({
        check: check({
          lastSuccessfulRunAt: t(0),
          recentRuns: [{ status: "unhealthy", timestamp: t(5) }],
        }),
      }),
    ).toEqual(t(0));
  });

  it("is null when the newest run is healthy", () => {
    expect(
      failingSince({
        check: check({ recentRuns: [{ status: "healthy", timestamp: t(1) }] }),
      }),
    ).toBeNull();
  });
});

describe("buildHealthcheckSituation", () => {
  const base = {
    systemId: "sys-1",
    environmentId: null,
    visibleIds: new Set(["cfg-1"]),
    transitions: [],
    failingRuns: [],
  };

  it("reports nothing for a system without assigned checks", () => {
    expect(buildHealthcheckSituation({ ...base, checks: [] })).toEqual({});
    expect(
      buildHealthcheckSituation({
        ...base,
        checks: [check({ enabled: false })],
      }),
    ).toEqual({});
  });

  it("reports paused when every assigned check is paused", () => {
    expect(
      buildHealthcheckSituation({
        ...base,
        checks: [check({ paused: true, status: "unhealthy" })],
      }).status?.status,
    ).toBe("paused");
  });

  it("lists failing checks with locations, last result and since", () => {
    const part = buildHealthcheckSituation({
      ...base,
      transitions: [
        { environmentId: "prod", toStatus: "unhealthy", at: t(10) },
        { environmentId: "stage", toStatus: "healthy", at: t(3) },
      ],
      failingRuns: [
        {
          configurationId: "cfg-1",
          reason: "connection refused",
          timestamp: t(12),
        },
      ],
      checks: [
        check({
          status: "unhealthy",
          recentRuns: [
            { status: "healthy", timestamp: t(8) },
            { status: "unhealthy", timestamp: t(9) },
          ],
          perEnvironment: [
            {
              environmentId: "prod",
              sourceId: "sat-eu",
              sourceLabel: "EU",
              status: "unhealthy",
            },
            {
              environmentId: "prod",
              sourceId: null,
              sourceLabel: "Local",
              status: "healthy",
            },
            {
              environmentId: "stage",
              sourceId: null,
              status: "healthy",
            },
            {
              environmentId: "prod",
              sourceId: "gone",
              sourceLabel: "Old",
              sourceOrphaned: true,
              status: "unhealthy",
            },
          ],
        }),
        check({ configurationId: "cfg-2", configurationName: "DB" }),
      ],
    });
    expect(part.status).toEqual({
      status: "down",
      since: t(10),
      sinceEnvironmentId: "prod",
      environments: [
        { environmentId: "prod", status: "down" },
        { environmentId: "stage", status: "up" },
      ],
    });
    expect(part.failing).toEqual([
      {
        sourceId: "healthcheck",
        kind: "check",
        id: "cfg-1",
        name: "API",
        status: "down",
        since: t(9),
        locations: { failing: 1, total: 3, labels: ["EU"] },
        lastResult: "connection refused",
        lastResultAt: t(12),
        href: "/health-checks/cfg-1/systems/sys-1",
      },
    ]);
  });

  it("scopes status and failing to one environment", () => {
    const part = buildHealthcheckSituation({
      ...base,
      environmentId: "stage",
      checks: [
        check({
          status: "unhealthy",
          perEnvironment: [
            { environmentId: "prod", sourceId: null, status: "unhealthy" },
            { environmentId: "stage", sourceId: null, status: "healthy" },
          ],
        }),
      ],
    });
    expect(part.status?.status).toBe("up");
    expect(part.failing).toEqual([]);
  });

  it("ignores slices of environments disabled for the assignment", () => {
    const part = buildHealthcheckSituation({
      ...base,
      environmentId: "prod",
      checks: [
        check({
          status: "healthy",
          environmentIds: ["stage"],
          perEnvironment: [
            { environmentId: "prod", sourceId: null, status: "unhealthy" },
            { environmentId: "stage", sourceId: null, status: "healthy" },
          ],
        }),
      ],
    });
    // The only check does not run in prod: no verdict for prod.
    expect(part.status?.status).toBe("nodata");
  });
});

describe("buildHealthcheckActivity", () => {
  it("merges transitions and config changes newest first", () => {
    const items = buildHealthcheckActivity({
      systemId: "sys-1",
      transitions: [
        {
          id: "tr1",
          configurationId: "cfg-1",
          configurationName: "API",
          environmentId: null,
          fromStatus: "healthy",
          toStatus: "unhealthy",
          transitionedAt: t(5),
        },
      ],
      changes: [
        {
          id: "ch1",
          configurationId: "cfg-1",
          configurationName: "API",
          systemId: null,
          action: "updated",
          source: "api",
          actor: "Ada",
          changes: [{ path: "intervalSeconds", before: "60", after: "30" }],
          createdAt: t(4),
        },
        {
          id: "ch2",
          configurationId: "cfg-old",
          configurationName: "Old",
          systemId: "sys-1",
          action: "unassigned",
          source: "gitops",
          actor: "GitOps",
          changes: [],
          createdAt: t(6),
        },
      ],
      deletedConfigurationIds: new Set(["cfg-old"]),
      showDeletedNames: false,
      limit: 10,
    });
    expect(items).toEqual([
      {
        id: "healthcheck:change:ch2",
        sourceId: "healthcheck",
        kind: "config-change",
        at: t(6),
        title: "Health check unassigned: a check that no longer exists",
        status: null,
        actor: "GitOps",
        href: null,
      },
      {
        id: "healthcheck:transition:tr1",
        sourceId: "healthcheck",
        kind: "status",
        at: t(5),
        title: "API went from up to down",
        status: "down",
        actor: null,
        href: "/health-checks/cfg-1/systems/sys-1",
      },
      {
        id: "healthcheck:change:ch1",
        sourceId: "healthcheck",
        kind: "config-change",
        at: t(4),
        title: "Health check updated: API (intervalSeconds)",
        status: null,
        actor: "Ada",
        href: "/health-checks/cfg-1",
      },
    ]);
  });
});
