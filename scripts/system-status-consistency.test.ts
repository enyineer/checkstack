/**
 * Cross-surface guard for the ONE system status model (UX critic H5).
 *
 * The same system must read the same on every surface. Each surface derives
 * its status through a different pure function (triage groups for Home and the
 * sidebar badge, the hub merge for the system page, the table logic for the
 * Systems list, the banner logic for the page header). This test feeds the
 * SAME scenario through every one of them and requires one answer, so a
 * surface that stops using the shared derivation (`resolveSystemStatus`) or a
 * triage rule that lets an issue improve the measured health fails here.
 */
import { describe, expect, it } from "bun:test";
import type { StatusKind } from "../core/common/src/index.ts";
import {
  buildGroups,
  computeSystemIssues,
  type SourceDrafts,
} from "../core/triage-backend/src/aggregate.ts";
import {
  verdictsFromGroups,
  groupTone,
  countTones,
  resolveSystemStatus,
  TRIAGE_TONE_BUCKETS,
} from "../core/triage-common/src/index.ts";
import {
  applyStatusSource,
  mergeSituation,
} from "../core/catalog-backend/src/system-hub/merge.logic.ts";
import {
  buildSystemsTableRows,
  resolveSystemStatuses,
} from "../core/catalog-frontend/src/components/systems/systemsTable.logic.ts";
import { dependencyListRows } from "../core/dependency-frontend/src/components/dependencyMap.logic.ts";
import { resolveUpstreamStatus } from "../core/dependency-frontend/src/components/upstreamStatus.logic.ts";
import { navDecoratorModel } from "../core/healthcheck-frontend/src/components/navDecorator.logic.ts";
import { DEPENDENCY_TRIAGE_KIND } from "../core/dependency-backend/src/triage-source.ts";
import { MAINTENANCE_TRIAGE_KIND } from "../core/maintenance-backend/src/triage-source.ts";
import { resolveBannerStatus } from "../core/catalog-frontend/src/components/system-hub/outageBanner.logic.ts";
import { buildSystemHealthFrame } from "../core/dashboards-backend/src/core-widget-readers.ts";
import { problemsFromGroups } from "../core/dashboard-frontend/src/logic/triageProblems.ts";
// The kinds the owning plugins really contribute, so a change to their
// folding / demotion declarations is caught here too.
import { CHECK_TRIAGE_KIND } from "../core/healthcheck-backend/src/triage/issue-source.ts";
import { INCIDENT_TRIAGE_KIND } from "../core/incident-backend/src/triage-source.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { statusKindOrUndefined, statusKindSchema } from "../core/common/src/index.ts";
import {
  BUILTIN_WIDGET_IDS,
  deriveOverallStatus,
  statusKindToPublic,
  type PublicStatus,
} from "../core/status-page-common/src/index.ts";
import { resolvePublicSystemStatus, visitorIssues } from "../core/healthcheck-backend/src/status-page/rollup.ts";
import { SLO_TRIAGE_KIND, deriveSloTriageDrafts } from "../core/slo-backend/src/triage-source.ts";
import { SloObjectiveSchema, SloStatusSchema } from "../core/slo-common/src/index.ts";
import { incidentPublicImpact } from "../core/incident-backend/src/status-page-widget.ts";
import { incidentSeverityToKind } from "../core/incident-common/src/index.ts";

const REPO_ROOT = join(import.meta.dir, "..");

const SYSTEM = "jellyfin";
const NOW = new Date("2026-12-11T12:00:00Z");

interface Scenario {
  name: string;
  /** What the checks measure (`getBulkSystemHealthStatus` / hub slice). */
  health: "healthy" | "degraded" | "unhealthy";
  sources: SourceDrafts[];
  expected: StatusKind;
  /** What visitors of a status page see, when an internal problem is left out. */
  expectedForVisitors?: StatusKind;
}

const DOWN_CHECK: SourceDrafts = {
  sourceId: "healthcheck.issues",
  kinds: [CHECK_TRIAGE_KIND],
  drafts: [{ systemId: SYSTEM, dedupeKey: "https", severity: "error", title: "HTTPS" }],
};

const incident = (
  severity: "critical" | "error" | "info",
  status: StatusKind | undefined,
): SourceDrafts => ({
  sourceId: "incident.issues",
  kinds: [INCIDENT_TRIAGE_KIND],
  drafts: [{ systemId: SYSTEM, dedupeKey: "inc-12", severity, title: "INC-12", status }],
});

/** A missed SLO, exactly as the SLO plugin reports it. */
const MISSED_SLO: SourceDrafts = {
  sourceId: "slo.issues",
  kinds: [SLO_TRIAGE_KIND],
  drafts: deriveSloTriageDrafts({
    rows: [
      {
        objective: SloObjectiveSchema.parse({
          id: "slo-1",
          systemId: SYSTEM,
          healthCheckConfigurationId: null,
          target: 99.9,
          windowDays: 30,
          dependencyExclusion: "strict",
          excludeMaintenanceWindows: false,
          burnRateThresholds: {},
          createdAt: NOW,
          updatedAt: NOW,
        }),
        status: SloStatusSchema.parse({
          objectiveId: "slo-1",
          systemId: SYSTEM,
          target: 99.9,
          windowDays: 30,
          healthCheckConfigurationId: null,
          healthCheckConfigurationName: null,
          currentAvailability: 99.5,
          strictAvailability: 99.5,
          errorBudgetTotalMinutes: 43.2,
          errorBudgetConsumedMinutes: 216,
          errorBudgetConsumedStrictMinutes: 216,
          errorBudgetRemainingMinutes: -172.8,
          errorBudgetRemainingPercent: -400,
          burnRate: 5,
          dependencyExclusion: "strict",
          isBreaching: true,
          hasOpenDowntime: false,
          attribution: [],
        }),
      },
    ],
  }),
};

const SCENARIOS: Scenario[] = [
  {
    // An SLO looks back over weeks. The system works now, so it is not Down.
    name: "healthy checks + missed SLO",
    health: "healthy",
    sources: [MISSED_SLO],
    expected: "degraded",
    // An SLO is an internal target: visitors see that the service works.
    expectedForVisitors: "up",
  },
  {
    name: "down check + missed SLO",
    health: "unhealthy",
    sources: [DOWN_CHECK, MISSED_SLO],
    expected: "down",
  },
  {
    name: "down check + major incident without override",
    health: "unhealthy",
    sources: [DOWN_CHECK, incident("error", "degraded")],
    expected: "down",
  },
  {
    name: "down check + minor incident",
    health: "unhealthy",
    sources: [DOWN_CHECK, incident("info", undefined)],
    expected: "down",
  },
  {
    name: "healthy checks + critical incident",
    health: "healthy",
    sources: [incident("critical", "down")],
    expected: "down",
  },
  {
    name: "healthy checks + major incident",
    health: "healthy",
    sources: [incident("error", "degraded")],
    expected: "degraded",
  },
];

const HEALTH_KIND: Record<Scenario["health"], StatusKind> = {
  healthy: "up",
  degraded: "degraded",
  unhealthy: "down",
};

function surfaces(scenario: Scenario): Record<string, StatusKind | undefined> {
  // Home / sidebar badge / wall: the triage group.
  const { groups } = buildGroups({
    issuesBySystem: computeSystemIssues({ sources: scenario.sources }),
    globalFingerprints: new Map(),
    describe: new Map(),
    acks: new Map(),
    snoozes: new Map(),
    now: NOW,
    includeSnoozed: true,
    includeAcknowledged: true,
  });
  const verdict = verdictsFromGroups({ groups }).get(SYSTEM) ?? null;

  // Systems list.
  const [row] = buildSystemsTableRows({
    systems: [
      { id: SYSTEM, name: "Jellyfin", description: null, metadata: null, createdAt: NOW, updatedAt: NOW },
    ],
    groups: [],
    statuses: { [SYSTEM]: scenario.health },
    verdicts: new Map([[SYSTEM, verdict]]),
  });

  // System page: the hub merge with triage as the status source.
  const situation = mergeSituation({
    reachSourceIds: new Set<string>(),
    systemId: SYSTEM,
    evaluatedAt: NOW,
    environmentNames: new Map(),
    parts: applyStatusSource({
      contributed: [
        {
          sourceId: "healthcheck.issues",
          label: "healthcheck.issues",
          outcome: "ok",
          value: {
            status: {
              status: HEALTH_KIND[scenario.health],
              since: null,
              sinceEnvironmentId: null,
              environments: [],
            },
          },
        },
      ],
      statusOutcome: verdict
        ? {
            sourceId: "triage",
            label: "triage",
            outcome: "ok",
            value: { status: verdict, since: null, sinceEnvironmentId: null, environments: [] },
          }
        : { sourceId: "triage", label: "triage", outcome: "ok", value: null },
    }),
  });

  const group = groups.find((g) => g.systemId === SYSTEM);
  const homeTone = group ? groupTone({ group }) : undefined;
  const dashboardTone = problemsFromGroups({ groups })[0]?.worstTone;
  const widgetFrame = buildSystemHealthFrame({ groups, systemCount: 1 }).frame;
  // The widget's row status is a data-frame cell (string | number | null);
  // parse it back into the Porcelain vocabulary.
  const widgetCell =
    widgetFrame.kind === "table" ? widgetFrame.rows[0]?.status : undefined;
  const widgetRowStatus = statusKindSchema.safeParse(widgetCell);

  return {
    // The Home table row badge and the summary count read the SAME status:
    // the row from the group's verdict, the summary bucket from `groupTone`.
    homeRow: group?.status ?? undefined,
    homeSummary: homeTone
      ? statusKindOrUndefined(TRIAGE_TONE_BUCKETS[homeTone].status)
      : undefined,
    // The dashboard's System health widget: its table row status and the
    // bucket its fleet-health legend counts the system in.
    dashboardWidgetRow: widgetRowStatus.success ? widgetRowStatus.data : undefined,
    dashboardWidgetTone: dashboardTone
      ? statusKindOrUndefined(TRIAGE_TONE_BUCKETS[dashboardTone].status)
      : undefined,
    systemsList: row?.status,
    systemPage: situation.status,
    systemHeader: resolveBannerStatus({
      triageStatus: verdict,
      situationStatus: situation.status,
    }),
  };
}

/**
 * The public status page: the health widgets resolve each system from the
 * same triage issues and measured health (`resolvePublicSystemStatus`), so the
 * public word must be the app's status on the public vocabulary. Only an
 * internal problem (a missed SLO) is left out, and only when nothing else is wrong.
 */
function statusPageSurface(scenario: Scenario): PublicStatus {
  const issues = computeSystemIssues({ sources: scenario.sources }).get(SYSTEM) ?? [];
  const { groups } = buildGroups({
    issuesBySystem: new Map([[SYSTEM, issues]]),
    globalFingerprints: new Map(),
    describe: new Map(),
    acks: new Map(),
    snoozes: new Map(),
    now: NOW,
    includeSnoozed: true,
    includeAcknowledged: true,
  });
  const group = groups.find((g) => g.systemId === SYSTEM);
  return resolvePublicSystemStatus({
    health: HEALTH_KIND[scenario.health],
    issues: visitorIssues({ issues: group?.issues ?? [] }),
    issuesComplete: true,
  });
}

describe("one system status on every surface", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const statuses = surfaces(scenario);
      for (const [surface, status] of Object.entries(statuses)) {
        expect({ surface, status }).toEqual({ surface, status: scenario.expected });
      }
      // The public status page says the same thing in its own words.
      expect({ surface: "statusPage", status: statusPageSurface(scenario) }).toEqual({
        surface: "statusPage",
        status: statusKindToPublic({ kind: scenario.expectedForVisitors ?? scenario.expected }),
      });
    });
  }

  it("counts a major incident with no health checks as degraded, never critical", () => {
    // The Home one-status bug: a system with only a major incident (no checks)
    // showed "1 critical, 0 degraded" in the summary while its row read
    // "Degraded" and the dashboard widget said "1 Critical". The major
    // incident's severity is `error`, but its status is `degraded`, and every
    // surface must read the status.
    const sources: SourceDrafts[] = [incident("error", "degraded")];
    const issues = computeSystemIssues({ sources }).get(SYSTEM) ?? [];
    const { groups } = buildGroups({
      issuesBySystem: new Map([[SYSTEM, issues]]),
      globalFingerprints: new Map(),
      describe: new Map(),
      acks: new Map(),
      snoozes: new Map(),
      now: NOW,
      includeSnoozed: true,
      includeAcknowledged: true,
    });
    const group = groups.find((g) => g.systemId === SYSTEM);
    if (!group) throw new Error("expected a group");
    // No health source answered, so the verdict IS the resolved status.
    expect(resolveSystemStatus({ issueStatus: group.status })).toBe("degraded");
    // The summary bucket and the dashboard tone agree with the row badge.
    expect(groupTone({ group })).toBe("warn");
    expect(countTones({ tones: groups.map((entry) => groupTone({ group: entry })) })).toEqual({ error: 0, warn: 1, info: 0 });
    expect(problemsFromGroups({ groups })[0]?.worstTone).toBe("warn");
    const widgetFrame = buildSystemHealthFrame({ groups, systemCount: 1 }).frame;
    expect(
      widgetFrame.kind === "table" ? widgetFrame.rows[0]?.status : undefined,
    ).toBe("degraded");
  });

  it("an open incident on the status page counts with the app's status", () => {
    // The incidents widget's `impact` (what the page banner rolls up) is the
    // status the incident gives its systems in triage.
    for (const severity of ["critical", "major", "minor"] as const) {
      const kind = statusKindOrUndefined(incidentSeverityToKind({ severity }));
      expect({ severity, impact: incidentPublicImpact({ severity }) }).toEqual({
        severity,
        impact: kind ? statusKindToPublic({ kind }) : undefined,
      });
    }
    // And the page banner never reads operational next to an open major one.
    const overall = deriveOverallStatus({
      blocks: [
        {
          id: "health",
          type: BUILTIN_WIDGET_IDS.systemHealth,
          data: { systems: [{ label: "Checkout", status: "operational" }] },
        },
        {
          id: "incidents",
          type: BUILTIN_WIDGET_IDS.incidents,
          data: {
            incidents: [
              {
                id: "inc-12",
                title: "Checkout errors",
                status: "investigating",
                severity: "major",
                impact: incidentPublicImpact({ severity: "major" }),
                systems: ["Checkout"],
                startedAt: NOW.toISOString(),
                updates: [],
              },
            ],
          },
        },
      ],
    });
    expect(overall.status).not.toBe("operational");
  });

  it("no status-page widget maps raw health onto the public vocabulary", () => {
    // A widget that reads only the checks ignores open incidents and
    // maintenances and drifts from the app again.
    const widgetSources = new Bun.Glob("{core,plugins}/*-backend/src/**/*.ts").scanSync({
      cwd: REPO_ROOT,
    });
    const offenders: string[] = [];
    const widgetFiles: string[] = [];
    for (const file of widgetSources) {
      if (file.endsWith(".test.ts")) continue;
      const source = readFileSync(join(REPO_ROOT, file), "utf8");
      if (!source.includes("defineWidgetType(")) continue;
      widgetFiles.push(file);
      const readsHealth = /\bhealthToStatusKind\(/.test(source);
      const usesTheRule = /\bresolvePublicSystemStatus\(/.test(source);
      if (readsHealth && !usesTheRule) offenders.push(file);
    }
    // The health widgets are among the scanned files (the scan is not vacuous).
    expect(widgetFiles).toContain("core/healthcheck-backend/src/status-page/widgets.ts");
    expect(offenders).toEqual([]);
  });

  it("only what is broken now makes a system Down", () => {
    // A check that fails, an incident a person declares, and a dependency that
    // is down. An SLO, an anomaly, a log pattern or a trend is Degraded at most.
    const MAY_SAY_DOWN = ["healthcheck-", "incident-", "dependency-"];
    const offenders: string[] = [];
    let scanned = 0;
    for (const file of new Bun.Glob("{core,plugins}/*/src/**/{signals,triage-source,issue-source,system-hub}.ts").scanSync({
      cwd: REPO_ROOT,
    })) {
      const pkg = file.split("/")[1] ?? "";
      if (/^(triage|catalog)-/.test(pkg) || MAY_SAY_DOWN.some((prefix) => pkg.startsWith(prefix))) continue;
      scanned++;
      const source = readFileSync(join(REPO_ROOT, file), "utf8").replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      if (/["']down["']/.test(source)) offenders.push(file);
    }
    expect(scanned).toBeGreaterThan(5);
    expect(offenders).toEqual([]);
  });

  it("only checks, incidents, maintenances and dependencies change what visitors see", () => {
    // Every other problem kind is internal. A plugin that wants its kind on
    // public pages changes this list on purpose.
    const declared: string[] = [];
    let kinds = 0;
    for (const file of new Bun.Glob("{core,plugins}/*/src/**/*.ts").scanSync({ cwd: REPO_ROOT })) {
      if (/\.test(-utils)?\.ts$/.test(file) || file.startsWith("core/triage-common/")) continue;
      const source = readFileSync(join(REPO_ROOT, file), "utf8");
      if (!source.includes("defineTriageIssueKind(")) continue;
      kinds++;
      if (/^\s*countsForVisitors: true/m.test(source)) declared.push(file.split("/")[1] ?? "");
    }
    expect(kinds).toBeGreaterThan(5);
    expect(declared.toSorted()).toEqual([
      "dependency-backend",
      "healthcheck-backend",
      "incident-backend",
      "maintenance-backend",
    ]);
  });

  it("keeps the failing check listed next to a major incident on Home", () => {
    const issues = computeSystemIssues({
      sources: [DOWN_CHECK, incident("error", "degraded")],
    }).get(SYSTEM);
    expect(issues?.some((issue) => issue.kind === CHECK_TRIAGE_KIND.id)).toBe(true);
  });
});

/**
 * A list asks triage for every system in one read, a page asks for one. When the
 * cause is in the same answer, triage folds the affected system under it: the
 * list then said "No data" while the page said "Down". Every surface is fed the
 * answer IT gets here.
 */
describe("one status for a list read and a single read", () => {
  const CHECKOUT = "checkout-api";
  const PAYMENTS = "payments-service";
  const ORDERS_DB = "orders-db";
  const NAMES: Record<string, string> = {
    [CHECKOUT]: "checkout-api",
    [PAYMENTS]: "payments-service",
    [ORDERS_DB]: "orders-db",
  };
  const sources: SourceDrafts[] = [
    {
      sourceId: "healthcheck.issues",
      kinds: [CHECK_TRIAGE_KIND],
      drafts: [
        { systemId: PAYMENTS, dedupeKey: "https", severity: "error", title: "HTTPS", status: "down" },
      ],
    },
    {
      sourceId: "dependency.issues",
      kinds: [DEPENDENCY_TRIAGE_KIND],
      drafts: [
        {
          systemId: CHECKOUT,
          dedupeKey: PAYMENTS,
          severity: "error",
          status: "down",
          title: "payments-service is down",
          causedBySystemId: PAYMENTS,
        },
      ],
    },
    {
      sourceId: "maintenance.issues",
      kinds: [MAINTENANCE_TRIAGE_KIND],
      drafts: [
        {
          systemId: ORDERS_DB,
          dedupeKey: "m1",
          severity: "info",
          status: "maintenance",
          title: "Upgrade",
        },
      ],
    },
  ];
  /** The answer of `getIssues` for the given systems. */
  const answerFor = (systemIds: readonly string[]) => {
    const all = computeSystemIssues({ sources });
    return buildGroups({
      issuesBySystem: new Map([...all].filter(([id]) => systemIds.includes(id))),
      globalFingerprints: new Map(),
      describe: new Map(),
      acks: new Map(),
      snoozes: new Map(),
      now: NOW,
      includeSnoozed: true,
      includeAcknowledged: true,
    }).groups;
  };
  const everything = Object.keys(NAMES);
  const systems = everything.map((id) => ({
    id,
    name: NAMES[id] ?? id,
    description: null,
    metadata: null,
    createdAt: NOW,
    updatedAt: NOW,
  }));

  const CASES: {
    name: string;
    systemId: string;
    /** What the checks say; undefined = the system has none. */
    health: "healthy" | undefined;
    expected: StatusKind;
  }[] = [
    {
      // Only its own checks or an incident can make a system Down.
      name: "no checks, and a dependency it needs is down",
      systemId: CHECKOUT,
      health: undefined,
      expected: "degraded",
    },
    {
      name: "healthy checks in a maintenance",
      systemId: ORDERS_DB,
      health: "healthy",
      expected: "maintenance",
    },
    {
      name: "no checks in a maintenance",
      systemId: ORDERS_DB,
      health: undefined,
      expected: "maintenance",
    },
  ];

  for (const { name, systemId, health, expected } of CASES) {
    it(name, () => {
      const listVerdicts = verdictsFromGroups({ groups: answerFor(everything) });
      const own = answerFor([systemId]).find((group) => group.systemId === systemId);
      const situationStatus: StatusKind = health ? "up" : "nodata";
      const statuses = health ? { [systemId]: health } : {};
      const checkHealth = health ?? "unknown";
      const mapStatus = resolveUpstreamStatus({
        health: checkHealth,
        verdict: listVerdicts.get(systemId),
      });
      const header = resolveBannerStatus({
        triageStatus: own?.status ?? null,
        situationStatus,
      });
      expect({
        // The table and the grouped list draw the same rows.
        systemsList: buildSystemsTableRows({
          systems,
          groups: [],
          statuses,
          verdicts: listVerdicts,
        }).find((row) => row.system.id === systemId)?.status,
        manageList: resolveSystemStatuses({
          systems,
          statuses,
          verdicts: listVerdicts,
        }).get(systemId),
        // The page header and the preview drawer call the same function.
        pageHeader: header,
        mapBox: mapStatus,
        mapList: dependencyListRows({
          systems: [{ id: systemId, name: systemId, status: mapStatus ?? "nodata" }],
          edges: [{ source: systemId, target: "other" }],
        })[0]?.status,
        sidebar: navDecoratorModel({
          statuses: { [systemId]: { status: checkHealth } },
          verdicts: listVerdicts,
          systemId,
        })?.kind,
      }).toEqual({
        systemsList: expected,
        manageList: expected,
        pageHeader: expected,
        mapBox: expected,
        mapList: expected,
        sidebar: expected,
      });
    });
  }

  it("really folds the affected system, so the case above is not vacuous", () => {
    const groups = answerFor(everything);
    expect(groups.some((group) => group.systemId === CHECKOUT)).toBe(false);
    expect(
      groups.find((group) => group.systemId === PAYMENTS)?.downstream.map((s) => s.systemId),
    ).toEqual([CHECKOUT]);
  });

  it("no screen reads a status past the shared function", () => {
    // `groups.map((g) => [g.systemId, g.status])` drops the folded systems.
    const offenders = [
      ...new Bun.Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: REPO_ROOT }),
    ].filter(
      (file) =>
        !/\.test\.tsx?$/.test(file) &&
        file !== "core/triage-common/src/system-status.ts" &&
        /\[\s*(\w+)\.systemId,\s*\1\.status\s*\]/.test(
          readFileSync(join(REPO_ROOT, file), "utf8"),
        ),
    );
    expect(offenders).toEqual([]);
  });
});
