import { describe, expect, it } from "bun:test";
import { makeGroup, makeIssuesOutput } from "../testing/fixtures";
import {
  coverageNotes,
  earlySignalsText,
  isRed,
  outsideScopeHint,
  scopeSentence,
  updatedAgoText,
  verdictCounts,
  verdictHeadline,
} from "./verdict.logic";

const down = makeGroup({ systemId: "a" });
const degraded = makeGroup({ systemId: "b", status: "degraded", worstSeverity: "warn" });
const watch = makeGroup({ systemId: "c", status: null, worstSeverity: "info" });
const acked = makeGroup({
  systemId: "d",
  acknowledgement: { byUserId: "u", byName: "Nico", at: "2026-12-08T11:00:00Z", note: null },
});

describe("verdictCounts", () => {
  it("counts each system once by its state, and the acked ones", () => {
    const counts = verdictCounts({
      data: makeIssuesOutput({ groups: [down, degraded, watch, acked], healthy: { count: 11 } }),
    });
    expect(counts).toEqual({ down: 2, degraded: 1, watch: 1, up: 11, acknowledged: 1 });
  });

  it("keeps an unknown Up count unknown (never zero)", () => {
    expect(
      verdictCounts({ data: makeIssuesOutput({ healthy: { count: null } }) }).up,
    ).toBeNull();
  });

  it("is red for Down or Degraded only, not for Watch", () => {
    expect(isRed({ counts: verdictCounts({ data: makeIssuesOutput({ groups: [watch] }) }) })).toBe(false);
    expect(isRed({ counts: verdictCounts({ data: makeIssuesOutput({ groups: [degraded] }) }) })).toBe(true);
  });
});

describe("coverageNotes", () => {
  it("says plainly what is hidden by role and what failed", () => {
    const notes = coverageNotes({
      data: {
        inaccessibleSources: ["anomaly"],
        failedSources: ["traces"],
        sourceLabels: { anomaly: "Anomalies", traces: "Trace" },
      },
    });
    expect(notes).toEqual([
      { kind: "hidden", text: "Anomalies are hidden by your role", action: "ask-admin" },
      { kind: "failed", text: "Trace couldn't be checked", action: "retry" },
    ]);
  });

  it("is empty when every source answered", () => {
    expect(
      coverageNotes({ data: { inaccessibleSources: [], failedSources: [] } }),
    ).toEqual([]);
  });
});

describe("verdictHeadline", () => {
  it("is red when anything is Down or Degraded", () => {
    expect(verdictHeadline({ data: makeIssuesOutput({ groups: [degraded] }) })).toEqual({
      tone: "red",
      text: null,
    });
  });

  it("is amber for Watch only", () => {
    expect(verdictHeadline({ data: makeIssuesOutput({ groups: [watch] }) }).tone).toBe("amber");
  });

  it("reads the all-clear copy only for a complete answer", () => {
    expect(
      verdictHeadline({ data: makeIssuesOutput({ healthy: { count: 12 } }) }),
    ).toEqual({ tone: "green", text: "All 12 systems you can see are up" });
    expect(
      verdictHeadline({ data: makeIssuesOutput({ healthy: { count: 1 } }) }).text,
    ).toBe("The 1 system you can see is up");
  });

  it("is never green when coverage is incomplete", () => {
    for (const partial of [
      { inaccessibleSources: ["anomaly"] },
      { failedSources: ["traces"] },
    ]) {
      const headline = verdictHeadline({
        data: makeIssuesOutput({ healthy: { count: 12 }, ...partial }),
      });
      expect(headline.tone).toBe("amber");
      expect(headline.text).toBe("No problems found in what could be checked");
    }
  });

  it("is neutral, not green, when the scope size is unknown or empty", () => {
    expect(verdictHeadline({ data: makeIssuesOutput({ healthy: { count: null } }) }).tone).toBe("neutral");
    expect(verdictHeadline({ data: makeIssuesOutput({ healthy: { count: 0 } }) }).tone).toBe("neutral");
  });
});

describe("updatedAgoText", () => {
  const generatedAt = "2026-12-08T12:00:00.000Z";
  const at = (seconds: number) => new Date(Date.parse(generatedAt) + seconds * 1000);
  it("counts up live", () => {
    expect(updatedAgoText({ generatedAt, now: at(2) })).toBe("Updated just now");
    expect(updatedAgoText({ generatedAt, now: at(8) })).toBe("Updated 8s ago");
    expect(updatedAgoText({ generatedAt, now: at(125) })).toBe("Updated 2m ago");
    expect(updatedAgoText({ generatedAt, now: at(7300) })).toBe("Updated 2h ago");
  });
  it("is empty for an unreadable time", () => {
    expect(updatedAgoText({ generatedAt: "nope", now: new Date() })).toBe("");
  });
});

describe("scopeSentence", () => {
  const base = { systemCount: 14, environmentName: undefined };
  it("names the teams, the count and the environment", () => {
    expect(
      scopeSentence({ ...base, scope: "teams", teamNames: ["Payments", "Checkout"], environmentName: "Production" }),
    ).toBe("Showing systems owned by Payments, Checkout (14) · Production");
  });
  it("shortens a long team list", () => {
    expect(
      scopeSentence({ ...base, scope: "teams", teamNames: ["A", "B", "C", "D", "E"] }),
    ).toBe("Showing systems owned by A, B, C and 2 more (14)");
  });
  it("falls back while the teams are unknown, and leaves out an unknown count", () => {
    expect(
      scopeSentence({ ...base, scope: "teams", teamNames: undefined, systemCount: null }),
    ).toBe("Showing systems owned by your teams");
  });
  it("has starred and all variants", () => {
    expect(scopeSentence({ ...base, scope: "starred", teamNames: [] })).toBe("Showing your starred systems (14)");
    expect(scopeSentence({ ...base, scope: "all", teamNames: [] })).toBe("Showing all systems (14)");
  });
});

describe("outsideScopeHint and earlySignalsText", () => {
  it("words the systems outside the scope", () => {
    expect(outsideScopeHint({ outsideScope: { down: 2, degraded: 0 }, scopeLabel: "My teams" })).toBe(
      "2 more Down systems outside My teams",
    );
    expect(outsideScopeHint({ outsideScope: { down: 1, degraded: 3 }, scopeLabel: "Starred" })).toBe(
      "1 more Down system and 3 more Degraded systems outside Starred",
    );
  });
  it("says nothing without a count", () => {
    expect(outsideScopeHint({ outsideScope: null, scopeLabel: "x" })).toBeNull();
    expect(outsideScopeHint({ outsideScope: { down: 0, degraded: 0 }, scopeLabel: "x" })).toBeNull();
  });
  it("words early signals", () => {
    expect(earlySignalsText({ systemCount: 1 })).toBe("1 system has an early signal");
    expect(earlySignalsText({ systemCount: 3 })).toBe("3 systems have early signals");
  });
});
