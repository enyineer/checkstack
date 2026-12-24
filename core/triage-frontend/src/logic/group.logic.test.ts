import { describe, expect, it } from "bun:test";
import type { TriageGroup, TriageIssue } from "@checkstack/triage-common";
import {
  ageText,
  countWithUnit,
  downstreamText,
  groupStateWord,
  isQualifiedRuleGranted,
  issueFoldText,
  systemNameMap,
  orderTasks,
  taskActionText,
  taskGridColumns,
  taskKindText,
  taskNoteText,
} from "./group.logic";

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
      downstream: [],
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
    expect(ageText({ since: minutesAgo(34), now })).toBe("34 min");
    expect(ageText({ since: minutesAgo(180), now })).toBe("3 h");
    expect(ageText({ since: minutesAgo(3 * 24 * 60), now })).toBe("3 days");
  });

  it("a start 90 seconds ago reads minutes, never hours", () => {
    expect(ageText({ since: minutesAgo(1.5), now })).toBe("1 min");
    expect(ageText({ since: minutesAgo(2), now })).toBe("2 min");
  });
});

describe("group header", () => {
  it("uses the status word, or Watch for a group without one", () => {
    expect(groupStateWord({ group: group() })).toBe("Down");
    expect(
      groupStateWord({ group: group({ status: null, worstSeverity: "warn" }) }),
    ).toBe("Watch");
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

describe("counts and names", () => {
  it("counts downstream systems", () => {
    expect(downstreamText({ group: group() })).toBe("");
    expect(
      downstreamText({ group: group({ downstream: [{ systemId: "a", status: "down", since: null }, { systemId: "b", status: "down", since: null }] }) }),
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
  const soon = { kindLabel: "Maintenance soon", dueNoun: "Maintenance" };

  it("counts down to a due time with the kind's own noun", () => {
    const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
    expect(taskKindText({ task: { ...soon, dueAt: at(2 * 3_600_000) }, now })).toBe(
      "Maintenance in 2 h",
    );
    expect(taskKindText({ task: { ...soon, dueAt: at(20 * 60_000) }, now })).toBe(
      "Maintenance in 20 min",
    );
    expect(taskKindText({ task: { ...soon, dueAt: at(3 * 24 * 3_600_000) }, now })).toBe(
      "Maintenance in 3 days",
    );
    expect(taskKindText({ task: { ...soon, dueAt: at(-1000) }, now })).toBe(
      "Maintenance starting now",
    );
  });

  it("shows the kind's label when the kind declares no countdown or the task has no due time", () => {
    expect(taskKindText({ task: { kindLabel: "Incident needs an update" }, now })).toBe(
      "Incident needs an update",
    );
    expect(
      taskKindText({
        task: { kindLabel: "Automation failed", dueAt: now.toISOString() },
        now,
      }),
    ).toBe("Automation failed");
    expect(taskKindText({ task: soon, now })).toBe("Maintenance soon");
  });
});

describe("taskNoteText", () => {
  const note = (task: { title: string; kindLabel: string; dueAt?: string; dueNoun?: string }) =>
    taskNoteText({ task, now });

  it("never repeats what the title says", () => {
    expect(note({ title: "You are on call for Payments", kindLabel: "Your on-call" })).toBeNull();
    expect(note({ title: "Follow up on checkout-api", kindLabel: "Your follow-up" })).toBeNull();
  });

  it("keeps the kind when the title does not say it, and always the due time", () => {
    expect(note({ title: "INC-2 Checkout is failing", kindLabel: "Incident needs an update" })).toBe(
      "Incident needs an update",
    );
    expect(
      note({
        title: "Database maintenance",
        kindLabel: "Maintenance soon",
        dueNoun: "Maintenance",
        dueAt: new Date(now.getTime() + 7_200_000).toISOString(),
      }),
    ).toBe("Maintenance in 2 h");
  });
});

describe("taskActionText", () => {
  it("names the declared call to action, else a plain View", () => {
    expect(taskActionText({ task: { actionLabel: "Post an update" } })).toBe("Post an update");
    expect(taskActionText({ task: {} })).toBe("View");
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

describe("orderTasks", () => {
  it("orders by the rank each task kind declared, keeping order within a rank", () => {
    const tasks = [
      { rank: 100, id: "a" },
      { rank: 3, id: "o" },
      { rank: 1, id: "m1" },
      { rank: 0, id: "f" },
      { rank: 1, id: "m2" },
    ];
    expect(orderTasks({ tasks }).map((t) => t.id)).toEqual(["f", "m1", "m2", "o", "a"]);
  });
});

describe("task strip layout (UX critic M11)", () => {
  it("lets one task span the row and caps at three columns", () => {
    expect(taskGridColumns({ count: 1 })).toBe("grid-cols-1");
    expect(taskGridColumns({ count: 2 })).toBe("grid-cols-1 sm:grid-cols-2");
    expect(taskGridColumns({ count: 5 })).toBe("grid-cols-1 sm:grid-cols-2 lg:grid-cols-3");
  });

});
