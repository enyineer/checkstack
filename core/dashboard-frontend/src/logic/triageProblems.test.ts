import { describe, expect, it } from "bun:test";
import type { TriageGroup, TriageIssue } from "@checkstack/triage-common";
import {
  countByTone,
  fleetSize,
  problemsFromGroups,
  signalFromIssue,
  signalStatusOf,
} from "./triageProblems";

const issue = (over: Partial<TriageIssue>): TriageIssue => ({
  id: "healthcheck:s1:c1",
  systemId: "s1",
  environmentId: null,
  problemHref: null,
  source: "healthcheck",
  kind: "check",
  kindLabel: "Check",
  kindReason: "Failing check",
  severity: "error",
  tone: "error",
  status: "down",
  title: "Ping",
  since: "2026-12-08T10:00:00.000Z",
  foldedCount: 1,
  foldedUnit: "alerts",
  foldedIssueIds: [],
  expectedDuringMaintenance: false,
  ...over,
});

const group = (over: Partial<TriageGroup> & { systemId: string }): TriageGroup => ({
  systemName: `name-${over.systemId}`,
  systemHref: `/systems/${over.systemId}`,
  ownerTeam: null,
  ownerSource: null,
  status: "down",
  worstSeverity: "error",
  since: "2026-12-08T10:00:00.000Z",
  issues: [issue({ systemId: over.systemId })],
  foldedTotal: 1,
  downstreamSystemIds: [],
      downstream: [],
  acknowledgement: null,
  snoozedUntil: null,
  fingerprint: "healthcheck:error",
  ...over,
});

describe("signalFromIssue", () => {
  it("keeps status, links and the access rule, and picks the kind's icon", () => {
    expect(
      signalFromIssue({
        issue: issue({
          detail: "Unhealthy",
          href: "/health/c1",
          accessRule: "healthcheck.configuration.manage",
        }),
      }),
    ).toEqual({
      source: "healthcheck",
      tone: "error",
      status: "down",
      label: "Ping",
      detail: "Unhealthy",
      href: "/health/c1",
      accessRule: "healthcheck.configuration.manage",
      since: "2026-12-08T10:00:00.000Z",
      iconName: "HeartPulse",
    });
  });

  it("leads an incident title with its reference", () => {
    const signal = signalFromIssue({
      issue: issue({
        kind: "incident",
        source: "incident",
        title: "Elevated 5xx",
        reference: "INC-208",
      }),
    });
    expect(signal.label).toBe("INC-208 · Elevated 5xx");
    expect(signal.iconName).toBe("TriangleExclamationPoint");
  });

  it("leaves a neutral issue without a status", () => {
    const signal = signalFromIssue({
      issue: issue({ status: null, tone: "info", severity: "info" }),
    });
    expect(signal.status).toBeUndefined();
    expect(signalStatusOf({ signal })).toBe("neutral");
  });
});

describe("problemsFromGroups", () => {
  it("keeps triage's order and takes the tone from the system status", () => {
    const problems = problemsFromGroups({
      groups: [
        group({ systemId: "a", status: "down", worstSeverity: "critical" }),
        group({
          systemId: "b",
          status: "degraded",
          worstSeverity: "error",
          since: null,
          issues: [issue({ systemId: "b", severity: "error", tone: "error", status: "degraded" })],
        }),
      ],
    });
    expect(problems.map((p) => [p.systemId, p.worstTone, p.signalCount])).toEqual([
      ["a", "error", 1],
      ["b", "warn", 1],
    ]);
    expect(problems[0]).toMatchObject({
      systemName: "name-a",
      systemHref: "/systems/a",
      oldestSince: "2026-12-08T10:00:00.000Z",
    });
    expect(problems[1].oldestSince).toBeUndefined();
  });

  it("is empty for no groups", () => {
    expect(problemsFromGroups({ groups: [] })).toEqual([]);
  });
});

describe("countByTone", () => {
  it("counts each system once by its status tone", () => {
    const problems = problemsFromGroups({
      groups: [
        group({ systemId: "a", status: "down", worstSeverity: "critical" }),
        group({ systemId: "b", status: "down", worstSeverity: "error" }),
        group({ systemId: "c", status: "degraded", worstSeverity: "warn" }),
        group({ systemId: "d", status: null, worstSeverity: "info" }),
      ],
    });
    expect(countByTone(problems)).toEqual({ error: 2, warn: 1, info: 1 });
  });

  it("counts a major incident as degraded, never critical", () => {
    const problems = problemsFromGroups({
      groups: [group({ systemId: "a", status: "degraded", worstSeverity: "error" })],
    });
    expect(countByTone(problems)).toEqual({ error: 0, warn: 1, info: 0 });
  });
});

describe("signalStatusOf", () => {
  it("falls back to the tone when the issue has no status", () => {
    expect(signalStatusOf({ signal: { tone: "error" } })).toBe("down");
    expect(signalStatusOf({ signal: { tone: "warn" } })).toBe("degraded");
    expect(signalStatusOf({ signal: { tone: "info" } })).toBe("neutral");
    expect(signalStatusOf({ signal: { tone: "info", status: "maintenance" } })).toBe(
      "maintenance",
    );
  });
});

describe("fleetSize", () => {
  it("adds the healthy systems, and is unknown when triage does not know", () => {
    expect(fleetSize({ problems: 3, healthyCount: 7 })).toBe(10);
    expect(fleetSize({ problems: 3, healthyCount: null })).toBeNull();
  });
});
