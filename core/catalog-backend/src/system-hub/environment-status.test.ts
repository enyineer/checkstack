import { describe, expect, it } from "bun:test";
import { applyStatusSource, mergeSituation, type SourceOutcome } from "./merge.logic";
import type { SystemHubStatusPart, SystemSituationPart } from "@checkstack/catalog-backend-api";

/** The environment subline follows the one status model (never contradicts the header). */

const healthy: SourceOutcome<SystemSituationPart> = {
  sourceId: "healthcheck",
  label: "healthcheck",
  outcome: "ok",
  value: {
    status: {
      status: "up",
      since: null,
      sinceEnvironmentId: null,
      environments: [
        { environmentId: "env-prod", status: "up" },
        { environmentId: "env-stg", status: "up" },
      ],
    },
  },
};

function situationFor({
  status,
  scopedStatuses,
}: {
  status: "down" | "degraded" | "up";
  scopedStatuses: NonNullable<SystemHubStatusPart["scopedStatuses"]>;
}) {
  return mergeSituation({
    systemId: "sys-1",
    evaluatedAt: new Date("2026-12-07T12:00:00Z"),
    reachSourceIds: new Set<string>(),
    environmentNames: new Map([
      ["env-prod", "production"],
      ["env-stg", "staging"],
    ]),
    parts: applyStatusSource({
      contributed: [healthy],
      statusOutcome: {
        sourceId: "triage",
        label: "triage",
        outcome: "ok",
        value: {
          status,
          since: null,
          sinceEnvironmentId: null,
          environments: [],
          scopedStatuses,
        },
      },
    }),
  });
}

describe("applyStatusSource environment statuses", () => {
  it("a system-wide major incident turns every environment down, like the header", () => {
    const situation = situationFor({
      status: "down",
      scopedStatuses: [{ environmentId: null, status: "down" }],
    });
    expect(situation.status).toBe("down");
    expect(situation.environments.map((e) => e.status)).toEqual(["down", "down"]);
  });

  it("an environment-scoped issue only affects that environment", () => {
    const situation = situationFor({
      status: "degraded",
      scopedStatuses: [{ environmentId: "env-prod", status: "degraded" }],
    });
    expect(situation.environments.map((e) => [e.name, e.status])).toEqual([
      ["production", "degraded"],
      ["staging", "up"],
    ]);
  });

  it("a neutral issue (minor incident) changes nothing", () => {
    // A neutral issue never raises the system's own status either
    // (`resolveSystemStatus`), so the owner reports "up" here.
    const situation = situationFor({
      status: "up",
      scopedStatuses: [{ environmentId: null, status: null }],
    });
    expect(situation.environments.map((e) => e.status)).toEqual(["up", "up"]);
  });
});
