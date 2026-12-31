import { describe, expect, it } from "bun:test";
import {
  ProblemEventTypeSchema,
  ProblemStateSchema,
  type ProblemEventType,
} from "@checkstack/problems-common";
import {
  flattenEvidence,
  isHeadlineRedundant,
  problemDurationMs,
  problemEventLabel,
  problemEventText,
  problemFlappingLine,
  problemLifecycleLine,
  problemMetaFacts,
  problemOpenedWording,
  problemResponderLine,
  problemRecoveryLine,
  problemStateLabel,
  problemSeverityLabel,
  problemStateStatus,
} from "./problem-display.logic";

const fmt = (value: Date) => value.toISOString().slice(11, 16);
const at = (iso: string) => new Date(`2026-06-01T${iso}:00Z`);

describe("problem display", () => {
  it("labels and colors states", () => {
    expect(problemStateLabel({ state: "flapping" })).toBe("On and off");
    expect(problemStateStatus({ state: "open" })).toBe("down");
    expect(problemStateStatus({ state: "recovering" })).toBe("degraded");
    expect(problemStateStatus({ state: "closed" })).toBe("up");
    expect(problemEventLabel({ type: "relapsed" })).toBe("Came back");
  });

  it("tempers an open problem's color by its severity", () => {
    expect(problemStateStatus({ state: "open", severity: "critical" })).toBe(
      "down",
    );
    expect(problemStateStatus({ state: "open", severity: "error" })).toBe(
      "down",
    );
    expect(problemStateStatus({ state: "open", severity: "warning" })).toBe(
      "degraded",
    );
    expect(problemStateStatus({ state: "flapping", severity: "info" })).toBe(
      "neutral",
    );
    expect(problemStateStatus({ state: "closed", severity: "critical" })).toBe(
      "up",
    );
  });

  it("uses one severity scale: Critical, Warning, Info", () => {
    expect(problemSeverityLabel({ severity: "error" })).toBe("Critical");
    expect(problemSeverityLabel({ severity: "critical" })).toBe("Critical");
    expect(problemSeverityLabel({ severity: "warning" })).toBe("Warning");
    expect(problemSeverityLabel({ severity: "info" })).toBe("Info");
  });

  it("explains each lifecycle state in one sentence", () => {
    const base = { closeAt: null, flapCount: 0, closedAt: null };
    expect(
      problemLifecycleLine({
        problem: { ...base, state: "open" },
        formatTime: fmt,
      }),
    ).toBe("Still open.");
    expect(
      problemLifecycleLine({
        problem: { ...base, state: "recovering", closeAt: at("10:05") },
        formatTime: fmt,
      }),
    ).toBe("Recovering. Closes at 10:05 unless it comes back.");
    expect(
      problemLifecycleLine({
        problem: {
          ...base,
          state: "flapping",
          flapCount: 3,
          closeAt: at("11:00"),
        },
        formatTime: fmt,
      }),
    ).toBe(
      "It keeps coming back (3 times so far). Closes at 11:00 if it does not.",
    );
    expect(
      problemLifecycleLine({
        problem: {
          ...base,
          state: "closed",
          flapCount: 1,
          closedAt: at("12:00"),
        },
        formatTime: fmt,
      }),
    ).toBe("Closed at 12:00. It came back once before that.");
  });

  it("flattens nested evidence into rows", () => {
    expect(
      flattenEvidence({
        evidence: {
          failing: ["http", "dns"],
          latency: { p95: 830 },
          note: null,
          empty: [],
        },
      }),
    ).toEqual([
      { key: "failing", value: "http, dns" },
      { key: "latency.p95", value: "830" },
      { key: "note", value: "-" },
      { key: "empty", value: "-" },
    ]);
    expect(flattenEvidence({ evidence: null })).toEqual([]);
    expect(
      flattenEvidence({ evidence: { a: 1, b: 2, c: 3 }, maxRows: 2 }),
    ).toHaveLength(2);
  });

  it("measures duration until close or now", () => {
    expect(
      problemDurationMs({
        problem: { openedAt: at("10:00"), closedAt: at("10:30") },
        now: at("12:00"),
      }),
    ).toBe(30 * 60_000);
    expect(
      problemDurationMs({
        problem: { openedAt: at("10:00"), closedAt: null },
        now: at("10:10"),
      }),
    ).toBe(10 * 60_000);
  });

  it("words a recovery time of 0 without a healthy wait", () => {
    const dur = (ms: number) => `${ms / 60_000}m`;
    expect(problemRecoveryLine({ recoveryMs: 0, formatDuration: dur })).toBe(
      "Closes as soon as it is reported fixed",
    );
    expect(
      problemRecoveryLine({ recoveryMs: 120_000, formatDuration: dur }),
    ).toBe("Closes 2m after it recovered, unless it comes back");
  });

  it("does not promise a future close on a closed flapping problem", () => {
    const dur = (ms: number) => `${ms / 60_000}m`;
    const flapped = { flapCount: 1, flapStartedAt: at("04:38") };
    expect(
      problemFlappingLine({
        problem: { ...flapped, state: "closed" },
        stableMs: 45 * 60_000,
        formatTime: fmt,
        formatDuration: dur,
      }),
    ).toBe("Came back once since 04:38.");
    expect(
      problemFlappingLine({
        problem: { ...flapped, flapCount: 4, state: "flapping" },
        stableMs: 30 * 60_000,
        formatTime: fmt,
        formatDuration: dur,
      }),
    ).toBe(
      "Came back 4 times since 04:38. It closes after 30m without coming back. Nobody is notified about each return.",
    );
  });

  it("labels a backfilled problem's open time First seen, a normal one Opened", () => {
    expect(problemOpenedWording({ problem: { backfilled: true } })).toEqual({
      verb: "first seen",
      durationLabel: "Duration (at least)",
      evidenceAtOpenTitle: "When first seen",
    });
    for (const backfilled of [false, undefined]) {
      expect(problemOpenedWording({ problem: { backfilled } })).toEqual({
        verb: "opened",
        durationLabel: "Duration",
        evidenceAtOpenTitle: "When it opened",
      });
    }
    expect(problemEventLabel({ type: "opened", backfilled: true })).toBe(
      "First seen",
    );
    expect(problemEventLabel({ type: "opened", backfilled: false })).toBe(
      "Opened",
    );
    expect(problemEventLabel({ type: "opened" })).toBe("Opened");
    // Only the opening event changes.
    expect(problemEventLabel({ type: "closed", backfilled: true })).toBe(
      "Closed",
    );
  });
});

describe("words that fit every kind of problem", () => {
  // A vulnerable package never "failed" and a stream is never "healthy": the
  // shared sentences must not talk like a health check.
  const HEALTH_CHECK_WORDS = /\b(fail\w*|pass\w*|healthy|flapp\w*)\b/i;

  it("uses no health-check words in a state, an event or a lifecycle sentence", () => {
    const said = [
      ...ProblemStateSchema.options.flatMap((state) => [
        problemStateLabel({ state }),
        problemLifecycleLine({
          problem: { state, flapCount: 2, closeAt: at("10:05"), closedAt: at("11:00") },
          formatTime: fmt,
        }),
        problemFlappingLine({
          problem: { state, flapCount: 2, flapStartedAt: at("04:38") },
          stableMs: 60_000,
          formatTime: fmt,
          formatDuration: () => "1m",
        }),
      ]),
      ...ProblemEventTypeSchema.options.map((type) => problemEventLabel({ type })),
      problemRecoveryLine({ recoveryMs: 60_000, formatDuration: () => "1m" }),
      problemRecoveryLine({ recoveryMs: 0, formatDuration: () => "0s" }),
    ];
    for (const text of said) expect(text).not.toMatch(HEALTH_CHECK_WORDS);
  });
});

describe("problemEventText", () => {
  const read = (type: ProblemEventType, note: string | null) =>
    problemEventText({ event: { type, note }, title: "Checkout failing" });

  it("says who handles it, for new and for old entries", () => {
    expect(read("responder", "Ada is handling it")).toEqual({ label: "Ada is handling it" });
    expect(read("responder", "Responder: Ada")).toEqual({ label: "Ada is handling it" });
    expect(read("responder", "Responder cleared")).toEqual({ label: "Nobody is handling it" });
    expect(read("responder", null)).toEqual({ label: "Nobody is handling it" });
  });

  it("names a severity change by the words the reader sees, and drops one between equal words", () => {
    expect(read("escalated", "warning -> critical").note).toBe("From Warning to Critical");
    expect(read("escalated", "From warning to critical").note).toBe("From Warning to Critical");
    expect(read("escalated", "error -> critical").note).toBeUndefined();
  });

  it("never says the same thing twice", () => {
    expect(read("opened", "Checkout failing").note).toBeUndefined();
    expect(read("linked", "Linked: Linked: Incident Checkout down").note).toBe("Incident Checkout down");
    expect(read("closed", "Closed").note).toBeUndefined();
  });
});

describe("responder line", () => {
  it("names the responder, or says nobody is handling it", () => {
    expect(
      problemResponderLine({ responderUserId: "u1", responderName: "Ada" }),
    ).toBe("Ada is handling it");
    expect(
      problemResponderLine({ responderUserId: "u1", responderName: null }),
    ).toBe("Someone is handling it");
    expect(
      problemResponderLine({ responderUserId: null, responderName: null }),
    ).toBe("Nobody is handling it yet");
    expect(problemResponderLine({})).toBe("Nobody is handling it yet");
    expect(problemEventLabel({ type: "responder" })).toBe("Responder");
  });

  it("speaks to the viewer and goes past tense once the problem is closed", () => {
    expect(
      problemResponderLine({
        responderUserId: "me",
        responderName: "Ada",
        viewerId: "me",
      }),
    ).toBe("You are handling it");
    expect(
      problemResponderLine({
        responderUserId: "u1",
        responderName: "Ada",
        closed: true,
      }),
    ).toBe("Handled by Ada");
    expect(problemResponderLine({ closed: true })).toBe("Nobody took it");
  });
});

describe("problemMetaFacts", () => {
  const base = {
    kindLabel: "Health check failing",
    severity: "error" as const,
    backfilled: false,
    occurrence: 1,
  };
  it("shows the age for an open problem and never a second duration", () => {
    const facts = problemMetaFacts({
      problem: { ...base, state: "open" },
      duration: "3h 29m",
      openedAgo: "about 4 hours ago",
    });
    expect(facts).toEqual([
      "Health check failing",
      "Critical",
      "opened about 4 hours ago",
    ]);
  });
  it("shows how long a closed problem lasted", () => {
    const facts = problemMetaFacts({
      problem: { ...base, state: "closed", occurrence: 2 },
      duration: "3h 29m",
      openedAgo: "about 4 hours ago",
    });
    expect(facts).toEqual([
      "Health check failing",
      "Critical",
      "lasted 3h 29m",
      "occurrence 2",
    ]);
  });
});

describe("isHeadlineRedundant", () => {
  it("hides a headline that only repeats the title", () => {
    expect(
      isHeadlineRedundant({
        title: "Log error spike: Checkout API logs",
        headline: "Log error spike: Checkout API logs",
      }),
    ).toBe(true);
    expect(
      isHeadlineRedundant({
        title: "Satellite offline: US East",
        headline: "satellite offline - US East.",
      }),
    ).toBe(true);
  });

  it("keeps a headline that adds information", () => {
    expect(
      isHeadlineRedundant({
        title: "SLO missed: checkout-api (99.9% over 30 days)",
        headline: "checkout-api fell below its 99.9% availability goal",
      }),
    ).toBe(false);
  });
});
