import { describe, expect, it } from "bun:test";
import {
  EVERY_PROBLEM_FILTER,
  alertFilterSentence,
  alertFilterSummary,
  alertSkipText,
  decideProblemAlert,
  type PolicyAlertFilter,
} from "./alert-filter";

const critical: PolicyAlertFilter = { minSeverity: "error", problemKindIds: null };
const warning = { severity: "warning", kindId: "healthcheck.check-failing" } as const;

describe("decideProblemAlert", () => {
  it("alerts for every problem by default", () => {
    for (const severity of ["info", "warning", "error", "critical"] as const) {
      expect(
        decideProblemAlert({
          filter: EVERY_PROBLEM_FILTER,
          problem: { ...warning, severity },
          cause: "started",
        }),
      ).toBe("alert");
    }
  });

  it("holds back what is below the minimum and lets the minimum and above pass", () => {
    const decide = (severity: "warning" | "error" | "critical") =>
      decideProblemAlert({
        filter: critical,
        problem: { ...warning, severity },
        cause: "started",
      });
    expect(decide("warning")).toBe("below-severity");
    expect(decide("error")).toBe("alert");
    expect(decide("critical")).toBe("alert");
  });

  it("alerts only for the picked kinds", () => {
    const filter: PolicyAlertFilter = {
      minSeverity: "info",
      problemKindIds: ["slo.breach"],
    };
    expect(decideProblemAlert({ filter, problem: warning, cause: "started" })).toBe(
      "other-kind",
    );
    expect(
      decideProblemAlert({
        filter,
        problem: { ...warning, kindId: "slo.breach" },
        cause: "started",
      }),
    ).toBe("alert");
  });

  it("alerts for a rise only when the policy has a minimum it could have crossed", () => {
    expect(
      decideProblemAlert({
        filter: EVERY_PROBLEM_FILTER,
        problem: { ...warning, severity: "critical" },
        cause: "rose",
      }),
    ).toBe("nothing-to-raise");
    expect(
      decideProblemAlert({
        filter: critical,
        problem: { ...warning, severity: "critical" },
        cause: "rose",
      }),
    ).toBe("alert");
    expect(
      decideProblemAlert({ filter: critical, problem: warning, cause: "rose" }),
    ).toBe("below-severity");
  });
});

describe("the words for a filter", () => {
  it("summarizes only what is not every problem", () => {
    expect(alertFilterSummary({ filter: EVERY_PROBLEM_FILTER })).toBeNull();
    expect(alertFilterSummary({ filter: critical })).toBe("Critical problems only");
    expect(
      alertFilterSummary({
        filter: { minSeverity: "warning", problemKindIds: ["a.b"] },
      }),
    ).toBe("Warning and critical problems, 1 kind");
    expect(
      alertFilterSummary({
        filter: { minSeverity: "info", problemKindIds: ["a.b", "c.d"] },
      }),
    ).toBe("2 kinds of problems");
  });

  it("says why nobody was alerted", () => {
    expect(alertSkipText({ decision: "below-severity", filter: critical })).toBe(
      "On-call is not alerted: this policy only alerts for critical problems.",
    );
    expect(
      alertSkipText({
        decision: "below-severity",
        filter: { minSeverity: "warning", problemKindIds: null },
      }),
    ).toBe(
      "On-call is not alerted: this policy only alerts for warning and critical problems.",
    );
    expect(alertSkipText({ decision: "other-kind", filter: critical })).toBe(
      "On-call is not alerted: this policy does not alert for this kind of problem.",
    );
  });

  it("says on a system what a filtered policy alerts for", () => {
    expect(alertFilterSentence({ filter: EVERY_PROBLEM_FILTER })).toBeNull();
    expect(alertFilterSentence({ filter: critical })).toBe(
      "This policy only alerts for critical problems.",
    );
    expect(
      alertFilterSentence({
        filter: { minSeverity: "warning", problemKindIds: ["a.b"] },
      }),
    ).toBe("This policy only alerts for warning and critical problems of some kinds.");
    expect(
      alertFilterSentence({
        filter: { minSeverity: "info", problemKindIds: ["a.b"] },
      }),
    ).toBe("This policy only alerts for some kinds of problems.");
  });
});
