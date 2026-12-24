import { describe, expect, it } from "bun:test";
import {
  AcknowledgeSystemInputSchema,
  GetIssuesInputSchema,
  GetIssuesOutputSchema,
  SnoozeSystemInputSchema,
  TriageIssueDraftSchema,
  type GetIssuesOutput,
} from "./schemas";
import { projectIssuesForModel } from "./ai-projection";
import { SearchWallLinkSystemsInputSchema } from "./wall";
import {
  SEVERITY_RANK,
  severityToTone,
  toneToSeverity,
  worseSeverity,
} from "./severity";

const output: GetIssuesOutput = {
  groups: [
    {
      systemId: "sys-1",
      systemName: "checkout-api",
      systemHref: "/catalog/system/sys-1",
      ownerTeam: { id: "t1", name: "Payments" },
      ownerSource: null,
      status: "down",
      worstSeverity: "critical",
      since: "2026-12-07T10:00:00.000Z",
      issues: [
        {
          id: "incident.issues:sys-1:inc-1",
          systemId: "sys-1",
          environmentId: null,
          problemHref: null,
          source: "incident.issues",
          kind: "incident.incident",
          kindLabel: "Incident",
          kindReason: "Open incident",
          severity: "critical",
          tone: "error",
          status: "down",
          title: "Critical incident",
          detail: "Elevated 5xx",
          since: "2026-12-07T10:00:00.000Z",
          foldedCount: 3,
          foldedUnit: "alerts",
          href: "/incident/inc-1",
          accessRule: "incident.incident.read",
          relatedIncidentId: "inc-1",
          foldedIssueIds: ["healthcheck.issues:sys-1:c1:"],
          expectedDuringMaintenance: false,
        },
      ],
      foldedTotal: 3,
      downstreamSystemIds: ["sys-2"],
      downstream: [{ systemId: "sys-2", status: "down", since: null }],
      acknowledgement: {
        byUserId: "u1",
        byName: "Nico",
        at: "2026-12-07T10:05:00.000Z",
        note: null,
      },
      snoozedUntil: null,
      fingerprint: "abc",
    },
  ],
  healthy: { count: 4, noData: 0 },
  totals: { issues: 1, systems: 1, folded: 3 },
  snoozed: 0,
  scope: "all",
  availableScopes: [{ id: "all", label: "All", order: 1000 }],
  scopeInfo: { id: "all", label: "All", summary: "Showing all systems" },
  checkedSources: ["incident.issues"],
  earlySignals: null,
  outsideScope: null,
  inaccessibleSources: [],
  failedSources: [],
  generatedAt: "2026-12-07T10:06:00.000Z",
  systemStatuses: { "sys-1": "down" },
};

describe("triage schemas", () => {
  it("round-trips a full getIssues output", () => {
    expect(GetIssuesOutputSchema.parse(output)).toEqual(output);
  });

  it("accepts a minimal draft and rejects an empty dedupe key", () => {
    expect(
      TriageIssueDraftSchema.safeParse({
        systemId: "s",
        dedupeKey: "k",
        severity: "warn",
        title: "t",
      }).success,
    ).toBe(true);
    expect(
      TriageIssueDraftSchema.safeParse({
        systemId: "s",
        dedupeKey: "",
        severity: "warn",
        title: "t",
      }).success,
    ).toBe(false);
  });

  it("requires an offset on snooze times", () => {
    expect(
      SnoozeSystemInputSchema.safeParse({
        systemId: "s",
        until: "2026-12-07T10:00:00+02:00",
      }).success,
    ).toBe(true);
    expect(
      SnoozeSystemInputSchema.safeParse({
        systemId: "s",
        until: "2026-12-07T10:00:00",
      }).success,
    ).toBe(false);
  });
});

describe("severity helpers", () => {
  it("ranks critical > error > warn > info", () => {
    expect(SEVERITY_RANK.critical).toBeGreaterThan(SEVERITY_RANK.error);
    expect(SEVERITY_RANK.error).toBeGreaterThan(SEVERITY_RANK.warn);
    expect(SEVERITY_RANK.warn).toBeGreaterThan(SEVERITY_RANK.info);
    expect(worseSeverity({ a: "warn", b: "critical" })).toBe("critical");
  });

  it("maps severities to tones and back", () => {
    expect(severityToTone({ severity: "critical" })).toBe("error");
    expect(severityToTone({ severity: "info" })).toBe("info");
    expect(toneToSeverity({ tone: "warn" })).toBe("warn");
  });
});

describe("projectIssuesForModel", () => {
  it("keeps what an agent needs and drops UI fields", () => {
    const lean = projectIssuesForModel(output) as {
      systems: Array<Record<string, unknown> & { issues: Array<Record<string, unknown>> }>;
    };
    expect(lean.systems[0].systemName).toBe("checkout-api");
    expect(lean.systems[0].acknowledgedBy).toBe("Nico");
    expect(lean.systems[0].affectedDownstream).toEqual(["sys-2"]);
    expect(lean.systems[0].issues[0].folded).toBe("3 alerts");
    expect(lean.systems[0].issues[0].href).toBeUndefined();
    expect(lean.systems[0].issues[0].accessRule).toBeUndefined();
    expect(JSON.stringify(lean).length).toBeLessThan(
      JSON.stringify(output).length,
    );
  });

  it("returns an unexpected shape unchanged", () => {
    const odd = { something: "else" };
    expect(projectIssuesForModel(odd)).toBe(odd);
  });
});

describe("W6 input bounds", () => {
  it("bounds system ids and the environment filter on the Home reads", () => {
    const tooLong = "x".repeat(201);
    expect(
      GetIssuesInputSchema.safeParse({ systemId: tooLong }).success,
    ).toBe(false);
    expect(
      GetIssuesInputSchema.safeParse({ environmentId: tooLong }).success,
    ).toBe(false);
    expect(GetIssuesInputSchema.safeParse({ systemIds: [tooLong] }).success).toBe(
      false,
    );
    expect(GetIssuesInputSchema.safeParse({ systemId: "sys-1" }).success).toBe(
      true,
    );
    expect(AcknowledgeSystemInputSchema.safeParse({ systemId: tooLong }).success).toBe(
      false,
    );
  });

  it("pages the wall-link system picker with a default and a max", () => {
    const defaults = SearchWallLinkSystemsInputSchema.parse({});
    expect(defaults.limit).toBe(25);
    expect(defaults.offset).toBe(0);
    expect(
      SearchWallLinkSystemsInputSchema.safeParse({ limit: 101 }).success,
    ).toBe(false);
    expect(
      SearchWallLinkSystemsInputSchema.safeParse({ offset: 100_001 }).success,
    ).toBe(false);
  });
});
