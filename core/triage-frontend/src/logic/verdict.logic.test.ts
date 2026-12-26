import { describe, expect, it } from "bun:test";
import type { GetIssuesOutput } from "@checkstack/triage-common";
import {
  makeAcknowledgement,
  makeGroup,
  makeIssuesOutput,
  makeSpanning,
} from "../testing/fixtures";
import { buildAttentionRows } from "./attention-rows.logic";
import {
  coverageNotes,
  earlySignalsText,
  isRed,
  outsideScopeText,
  scopeSentence,
  verdictHeadline,
} from "./verdict.logic";

const down = makeGroup({ systemId: "a" });
const degraded = makeGroup({ systemId: "b", status: "degraded", worstSeverity: "warn" });
const watch = makeGroup({ systemId: "c", status: null, worstSeverity: "info" });
const handled = makeGroup({ systemId: "d", acknowledgement: makeAcknowledgement() });

/** The headline of an answer, as the bar computes it. */
const headlineOf = (overrides: Partial<GetIssuesOutput>) => {
  const data = makeIssuesOutput(overrides);
  return verdictHeadline({ rows: buildAttentionRows({ data }), data });
};
const redOf = (overrides: Partial<GetIssuesOutput>) =>
  isRed({ rows: buildAttentionRows({ data: makeIssuesOutput(overrides) }) });

describe("isRed", () => {
  it("is red for Down or Degraded only, not for Watch", () => {
    expect(redOf({ groups: [watch] })).toBe(false);
    expect(redOf({ groups: [degraded] })).toBe(true);
  });

  it("stays red while an incident runs outside the scope", () => {
    expect(redOf({ spanningIssues: [makeSpanning({ inScope: false })] })).toBe(true);
  });
});

describe("verdictHeadline with problems", () => {
  it("says incidents and systems in one sentence, worst first, without a zero", () => {
    expect(
      headlineOf({
        groups: [down, makeGroup({ systemId: "e" }), degraded, watch, handled],
        spanningIssues: [makeSpanning()],
      }),
    ).toEqual({
      tone: "red",
      worst: "error",
      text: "1 critical incident, 2 systems down, 1 degraded, 1 to watch",
    });
    // An outage outside the scope does not change what this sentence speaks of.
    expect(
      headlineOf({ groups: [degraded], spanningIssues: [makeSpanning({ inScope: false })] }),
    ).toEqual({ tone: "red", worst: "warn", text: "1 system degraded" });
  });

  it("is amber for Watch only", () => {
    expect(headlineOf({ groups: [watch] })).toEqual({
      tone: "amber",
      worst: "info",
      text: "1 system to watch",
    });
  });

  it("says so when somebody has all of it", () => {
    expect(headlineOf({ groups: [handled] })).toEqual({
      tone: "amber",
      text: "Everything here is already being handled",
    });
  });

  it("does not count an incident outside the scope as the scope's own", () => {
    expect(headlineOf({ spanningIssues: [makeSpanning({ inScope: false })] }).text).toBe(
      "All 18 systems you can see are up",
    );
  });
});

describe("verdictHeadline with systems without data", () => {
  it("never calls them up in the all-clear", () => {
    const headline = headlineOf({ healthy: { count: 4, noData: 2 } });
    expect(headline.tone).toBe("green");
    expect(headline.text).toBe("No problems found, 4 up and 2 without data");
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
      { kind: "failed", text: "Trace could not be checked", action: "retry" },
    ]);
  });

  it("is empty when every source answered", () => {
    expect(
      coverageNotes({ data: { inaccessibleSources: [], failedSources: [] } }),
    ).toEqual([]);
  });
});

describe("verdictHeadline", () => {
  it("reads the all-clear copy only for a complete answer", () => {
    expect(
      headlineOf({ healthy: { count: 12, noData: 0 } }),
    ).toEqual({ tone: "green", text: "All 12 systems you can see are up" });
    expect(
      headlineOf({ healthy: { count: 1, noData: 0 } }).text,
    ).toBe("The 1 system you can see is up");
  });

  it("is never green when coverage is incomplete", () => {
    for (const partial of [
      { inaccessibleSources: ["anomaly"] },
      { failedSources: ["traces"] },
    ]) {
      const headline = headlineOf({ healthy: { count: 12, noData: 0 }, ...partial });
      expect(headline.tone).toBe("amber");
      expect(headline.text).toBe("No problems found in what could be checked");
    }
  });

  it("is neutral, not green, when the scope size is unknown or empty", () => {
    expect(headlineOf({ healthy: { count: null, noData: 0 } }).tone).toBe("neutral");
    expect(headlineOf({ healthy: { count: 0, noData: 0 } }).tone).toBe("neutral");
  });

  it("never claims 'No problems found' when nothing is watched yet", () => {
    const empty = headlineOf({ healthy: { count: 0, noData: 0 } });
    expect(empty.text).toBeNull();
    const unmeasured = headlineOf({ healthy: { count: 0, noData: 3 } });
    expect(unmeasured.tone).toBe("neutral");
    expect(unmeasured.text).toBe("3 systems have no data yet");
  });
});


describe("scopeSentence", () => {
  const base = { systemCount: 14, environmentName: undefined };
  it("uses the scope provider's summary, then the count and the environment", () => {
    expect(
      scopeSentence({ ...base, summary: "Showing systems owned by your teams", environmentName: "Production" }),
    ).toBe("Showing systems owned by your teams (14) · Production");
  });
  it("leaves out an unknown count", () => {
    expect(
      scopeSentence({ ...base, summary: "Showing all systems", systemCount: null }),
    ).toBe("Showing all systems");
  });
});

describe("outsideScopeText and earlySignalsText", () => {
  const rows = (inScope: boolean) =>
    buildAttentionRows({ data: { groups: [], spanningIssues: [makeSpanning({ inScope })] } });

  it("counts incidents and systems outside the scope in one short text", () => {
    expect(
      outsideScopeText({
        rows: rows(false),
        outsideScope: { down: 1, degraded: 1 },
        scopeLabel: "My teams",
        hasInScope: true,
      }),
    ).toBe("3 more outside My teams");
    expect(
      outsideScopeText({ rows: rows(false), outsideScope: null, scopeLabel: "My teams", hasInScope: false }),
    ).toBe("1 problem outside My teams");
  });

  it("says nothing without a count", () => {
    expect(
      outsideScopeText({ rows: rows(true), outsideScope: null, scopeLabel: "x", hasInScope: true }),
    ).toBeNull();
  });

  it("words early signals", () => {
    expect(earlySignalsText({ systemCount: 1 })).toBe("1 system has a possible anomaly");
    expect(earlySignalsText({ systemCount: 3 })).toBe("3 systems have possible anomalies");
  });
});
