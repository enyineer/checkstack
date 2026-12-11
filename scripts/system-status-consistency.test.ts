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
import { verdictsFromGroups } from "../core/triage-common/src/index.ts";
import {
  applyStatusSource,
  mergeSituation,
} from "../core/catalog-backend/src/system-hub/merge.logic.ts";
import { buildSystemsTableRows } from "../core/catalog-frontend/src/components/systems/systemsTable.logic.ts";
import { resolveBannerStatus } from "../core/catalog-frontend/src/components/system-hub/outageBanner.logic.ts";
// The kinds the owning plugins really contribute, so a change to their
// folding / demotion declarations is caught here too.
import { CHECK_TRIAGE_KIND } from "../core/healthcheck-backend/src/triage/issue-source.ts";
import { INCIDENT_TRIAGE_KIND } from "../core/incident-backend/src/triage-source.ts";

const SYSTEM = "jellyfin";
const NOW = new Date("2026-12-11T12:00:00Z");

interface Scenario {
  name: string;
  /** What the checks measure (`getBulkSystemHealthStatus` / hub slice). */
  health: "healthy" | "degraded" | "unhealthy";
  sources: SourceDrafts[];
  expected: StatusKind;
}

const DOWN_CHECK: SourceDrafts = {
  sourceId: "healthcheck",
  kind: CHECK_TRIAGE_KIND,
  drafts: [{ systemId: SYSTEM, dedupeKey: "https", severity: "error", title: "HTTPS" }],
};

const incident = (
  severity: "critical" | "error" | "info",
  status: StatusKind | undefined,
): SourceDrafts => ({
  sourceId: "incident",
  kind: INCIDENT_TRIAGE_KIND,
  drafts: [{ systemId: SYSTEM, dedupeKey: "inc-12", severity, title: "INC-12", status }],
});

const SCENARIOS: Scenario[] = [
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
    systemId: SYSTEM,
    evaluatedAt: NOW,
    environmentNames: new Map(),
    parts: applyStatusSource({
      contributed: [
        {
          sourceId: "healthcheck",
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
            outcome: "ok",
            value: { status: verdict, since: null, sinceEnvironmentId: null, environments: [] },
          }
        : { sourceId: "triage", outcome: "ok", value: null },
    }),
  });

  return {
    home: groups.find((g) => g.systemId === SYSTEM)?.status ?? HEALTH_KIND[scenario.health],
    systemsList: row?.status,
    systemPage: situation.status,
    systemHeader: resolveBannerStatus({
      triageStatus: verdict,
      situationStatus: situation.status,
    }),
  };
}

describe("one system status on every surface", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const statuses = surfaces(scenario);
      for (const [surface, status] of Object.entries(statuses)) {
        expect({ surface, status }).toEqual({ surface, status: scenario.expected });
      }
    });
  }

  it("keeps the failing check listed next to a major incident on Home", () => {
    const issues = computeSystemIssues({
      sources: [DOWN_CHECK, incident("error", "degraded")],
    }).get(SYSTEM);
    expect(issues?.some((issue) => issue.kind === "check")).toBe(true);
  });
});
