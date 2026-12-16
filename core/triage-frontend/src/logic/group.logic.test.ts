import { describe, expect, it } from "bun:test";
import type { TriageGroup, TriageIssue } from "@checkstack/triage-common";
import {
  acknowledgementText,
  ageText,
  countWithUnit,
  downstreamText,
  groupStateWord,
  healthyText,
  isQualifiedRuleGranted,
  issueFoldText,
  primaryAction,
  summaryText,
  systemNameMap,
  orderTasks,
  taskActionText,
  taskGridColumns,
  taskKindText,
} from "./group.logic";
import { summaryCounts } from "./home-table.logic";
import { countGroups } from "@checkstack/triage-common";

const now = new Date("2026-12-08T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

const issue = (overrides: Partial<TriageIssue> = {}): TriageIssue => ({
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
  title: "HTTP check",
  since: minutesAgo(34),
  foldedCount: 1,
  foldedUnit: "alerts",
  foldedIssueIds: [],
  expectedDuringMaintenance: false,
  ...overrides,
});

const group = (overrides: Partial<TriageGroup> = {}): TriageGroup => ({
  systemId: "s1",
  systemName: "checkout-api",
  systemHref: "/catalog/system/s1",
  ownerTeam: { id: "t1", name: "Payments" },
  ownerSource: null,
  status: "down",
  worstSeverity: "critical",
  since: minutesAgo(34),
  issues: [issue()],
  foldedTotal: 1,
  downstreamSystemIds: [],
  acknowledgement: null,
  snoozedUntil: null,
  fingerprint: "f",
  ...overrides,
});

describe("time text", () => {
  it("formats compact ages", () => {
    expect(ageText({ since: null, now })).toBe("");
    expect(ageText({ since: "garbage", now })).toBe("");
    expect(ageText({ since: minutesAgo(0.5), now })).toBe("now");
    expect(ageText({ since: minutesAgo(34), now })).toBe("34m");
    expect(ageText({ since: minutesAgo(180), now })).toBe("3h");
    expect(ageText({ since: minutesAgo(3 * 24 * 60), now })).toBe("3d");
  });

  it("a start 90 seconds ago reads minutes, never hours", () => {
    expect(ageText({ since: minutesAgo(1.5), now })).toBe("1m");
    expect(ageText({ since: minutesAgo(2), now })).toBe("2m");
  });
});

describe("group header", () => {
  it("uses the status word, or the severity for a neutral group", () => {
    expect(groupStateWord({ group: group() })).toBe("Down");
    expect(
      groupStateWord({ group: group({ status: null, worstSeverity: "warn" }) }),
    ).toBe("Degraded");
  });

  it("says who acknowledged and when", () => {
    expect(
      acknowledgementText({
        acknowledgement: {
          byUserId: "u",
          byName: "Nico",
          at: minutesAgo(12),
          note: null,
        },
        now,
      }),
    ).toBe("Acknowledged by Nico · 12m ago");
  });
});

describe("issueFoldText", () => {
  const names = new Map([["up1", "payments-db"]]);

  it("is empty for a single, plain issue", () => {
    expect(issueFoldText({ issue: issue(), systemNames: names })).toBe("");
  });

  it("names folded checks and folded alerts", () => {
    expect(
      issueFoldText({
        issue: issue({
          kind: "incident",
          foldedIssueIds: ["a", "b", "c"],
          foldedCount: 18,
        }),
        systemNames: names,
      }),
    ).toBe("3 checks · 18 alerts");
    expect(
      issueFoldText({
        issue: issue({ foldedIssueIds: ["a"] }),
        systemNames: names,
      }),
    ).toBe("1 check");
  });

  it("says what a dependency issue is downstream of", () => {
    expect(
      issueFoldText({
        issue: issue({ kind: "dependency", causedBySystemId: "up1" }),
        systemNames: names,
      }),
    ).toBe("downstream of payments-db");
    expect(
      issueFoldText({
        issue: issue({ kind: "dependency", causedBySystemId: "unknown" }),
        systemNames: names,
      }),
    ).toBe("downstream of another system");
  });

  it("marks maintenance-demoted issues", () => {
    expect(
      issueFoldText({
        issue: issue({ expectedDuringMaintenance: true, severity: "info" }),
        systemNames: names,
      }),
    ).toBe("expected during maintenance");
  });
});

describe("primaryAction", () => {
  it("opens the issue whose kind declares a primary action (an incident)", () => {
    expect(
      primaryAction({
        group: group({
          issues: [issue(), issue({ kind: "incident", primaryActionLabel: "Open incident", href: "/incident/i1" })],
        }),
      }),
    ).toEqual({ label: "Open incident", href: "/incident/i1" });
  });

  it("falls back to the system page, or nothing", () => {
    expect(primaryAction({ group: group() })).toEqual({
      label: "Open system",
      href: "/catalog/system/s1",
    });
    expect(primaryAction({ group: group({ systemHref: null }) })).toBeNull();
  });
});

describe("summary and footer", () => {
  it("counts the systems that need attention, and the acknowledged ones", () => {
    expect(
      summaryText({
        groups: [
          group({ systemId: "a", issues: [issue(), issue(), issue()] }),
          group({ systemId: "b" }),
          group({
            systemId: "c",
            acknowledgement: { byUserId: "u", byName: "Nico", at: minutesAgo(3), note: null },
          }),
        ],
      }),
    ).toBe("3 systems need attention · 1 acknowledged · worst first");
    expect(summaryText({ groups: [group()] })).toBe(
      "1 system needs attention · worst first",
    );
    expect(summaryText({ groups: [] })).toBe("Nothing needs attention");
  });

  // Regression (UX re-check M11): Home read "7 open problems", "3 critical"
  // and a badge of 3 on one screen. The line, the legend and the badge are
  // all counted from the same groups now.
  it("agrees with the tone legend and the sidebar badge", () => {
    const groups = [
      group({ systemId: "a", worstSeverity: "critical", issues: [issue(), issue()] }),
      group({ systemId: "b", worstSeverity: "error" }),
      group({ systemId: "c", worstSeverity: "warn", status: "degraded" }),
      group({
        systemId: "d",
        worstSeverity: "critical",
        acknowledgement: { byUserId: "u", byName: "Nico", at: minutesAgo(3), note: null },
      }),
    ];
    const legendTotal = summaryCounts({ groups }).reduce((sum, count) => sum + count.count, 0);
    const badge = countGroups({ groups });
    const line = summaryText({ groups });
    expect(line.startsWith(`${legendTotal} systems need attention`)).toBe(true);
    expect(legendTotal).toBe(badge.total);
    expect(line).toContain(`${badge.total - badge.unacknowledged} acknowledged`);
  });

  it("counts healthy systems in the scope", () => {
    expect(healthyText({ count: 38, scope: "teams" })).toBe(
      "38 systems in My teams are up",
    );
    expect(healthyText({ count: 1, scope: "all" })).toBe("1 system is up");
    expect(healthyText({ count: 0, scope: "all" })).toBeNull();
    expect(healthyText({ count: null, scope: "all" })).toBeNull();
  });

  it("counts downstream systems", () => {
    expect(downstreamText({ group: group() })).toBe("");
    expect(
      downstreamText({ group: group({ downstreamSystemIds: ["a", "b"] }) }),
    ).toBe("Also affects 2 downstream systems");
  });

  it("maps system ids to names", () => {
    expect(systemNameMap({ groups: [group()] }).get("s1")).toBe("checkout-api");
  });

  it("formats counts with units", () => {
    expect(countWithUnit({ count: 1284, unit: "lines" })).toBe("1,284 lines");
    expect(countWithUnit({ count: 1, unit: "runs" })).toBe("1 run");
  });
});

describe("taskKindText", () => {
  it("says when maintenance starts", () => {
    expect(
      taskKindText({
        task: {
          kind: "maintenance_soon",
          dueAt: new Date(now.getTime() + 2 * 3_600_000).toISOString(),
        },
        now,
      }),
    ).toBe("Maintenance in 2 h");
    expect(
      taskKindText({
        task: {
          kind: "maintenance_soon",
          dueAt: new Date(now.getTime() + 20 * 60_000).toISOString(),
        },
        now,
      }),
    ).toBe("Maintenance in 20 min");
  });

  it("labels known kinds and humanizes unknown ones", () => {
    expect(taskKindText({ task: { kind: "incident_needs_update" }, now })).toBe(
      "Incident needs an update",
    );
    expect(taskKindText({ task: { kind: "automation_failed" }, now })).toBe(
      "Automation failed",
    );
    expect(taskKindText({ task: { kind: "review_runbook" }, now })).toBe(
      "Review runbook",
    );
  });
});

describe("isQualifiedRuleGranted", () => {
  it("matches exact, wildcard and manage-implies-read grants", () => {
    expect(
      isQualifiedRuleGranted({ granted: ["*"], ruleId: "incident.incident.read" }),
    ).toBe(true);
    expect(
      isQualifiedRuleGranted({
        granted: ["incident.incident.manage"],
        ruleId: "incident.incident.read",
      }),
    ).toBe(true);
    expect(
      isQualifiedRuleGranted({
        granted: ["incident.incident.read"],
        ruleId: "incident.incident.manage",
      }),
    ).toBe(false);
    expect(
      isQualifiedRuleGranted({ granted: [], ruleId: "healthcheck.status" }),
    ).toBe(false);
  });
});

describe("orderTasks and the strip labels", () => {
  it("puts follow-ups first, then maintenance, then on-call, then the rest, keeping order within a kind", () => {
    const tasks = [
      { kind: "automation_failed", id: "a" },
      { kind: "on_call", id: "o" },
      { kind: "maintenance_soon", id: "m1" },
      { kind: "follow_up", id: "f" },
      { kind: "maintenance_soon", id: "m2" },
    ];
    expect(orderTasks({ tasks }).map((t) => t.id)).toEqual([
      "f",
      "m1",
      "m2",
      "o",
      "a",
    ]);
  });

  it("labels follow-ups and on-call like the strip", () => {
    expect(taskKindText({ task: { kind: "follow_up" }, now })).toBe("Your follow-up");
    expect(taskKindText({ task: { kind: "on_call" }, now })).toBe("Your on-call");
  });
});

describe("upcoming maintenance label", () => {
  it("counts hours, then days", () => {
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    expect(
      taskKindText({
        task: { kind: "maintenance_upcoming", dueAt: at(5 * 3_600_000) },
        now,
      }),
    ).toBe("Maintenance in 5 h");
    expect(
      taskKindText({
        task: { kind: "maintenance_upcoming", dueAt: at(3 * 24 * 3_600_000) },
        now,
      }),
    ).toBe("Maintenance in 3 d");
  });

  it("orders upcoming maintenance after the needs-action maintenance", () => {
    expect(
      orderTasks({
        tasks: [
          { kind: "on_call", id: "o" },
          { kind: "maintenance_upcoming", id: "u" },
          { kind: "maintenance_soon", id: "s" },
        ],
      }).map((t) => t.id),
    ).toEqual(["s", "u", "o"]);
  });
});

describe("task strip layout (UX critic M11)", () => {
  it("lets one task span the row and caps at three columns", () => {
    expect(taskGridColumns({ count: 1 })).toBe("grid-cols-1");
    expect(taskGridColumns({ count: 2 })).toBe("grid-cols-1 sm:grid-cols-2");
    expect(taskGridColumns({ count: 5 })).toBe("grid-cols-1 sm:grid-cols-2 lg:grid-cols-3");
  });

  it("names what a linked task opens", () => {
    expect(taskActionText({ kind: "automation_failed" })).toBe("Open the failed run");
    expect(taskActionText({ kind: "something_new" })).toBe("Open");
  });
});
