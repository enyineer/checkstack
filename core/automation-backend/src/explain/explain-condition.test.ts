import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import type { Condition } from "@checkstack/automation-common";
import { evaluateCondition } from "../dispatch/condition";
import { trackScopeReads } from "../dispatch/condition-reads";
import { explainCondition, formatDuration } from "./explain-condition";

const filters = createDefaultFilterRegistry();

// Tuesday 2026-01-06 14:30 UTC (15:30 in Europe/Berlin).
const NOW = new Date("2026-01-06T14:30:00Z");
const clock = { now: NOW, label: "the current time" };

const scope: Record<string, unknown> = {
  trigger: { id: "t", event: "e", payload: { severity: "high", latency: 750, open: true } },
  artifacts: {},
  variables: {},
  health: {
    system: { p95_latency_ms: 700 },
    systems: {
      "sys-1": { status: "unhealthy", in_status_for_ms: 120_000 },
      "sys-2": { status: "healthy", in_status_for_ms: 3_600_000 },
    },
  },
};

const explain = (condition: Condition) =>
  explainCondition({ condition, scope, filters, clock });

describe("explainCondition: numeric_state", () => {
  it("passes with the actual value and the expected range", () => {
    const result = explain({
      numeric_state: { value: "trigger.payload.latency", above: 500, below: 800 },
    });
    expect(result.passed).toBe(true);
    expect(result.clauses).toEqual([
      {
        expression: "trigger.payload.latency is above 500 and below 800",
        passed: true,
        actual: "750",
        expected: "above 500 and below 800",
        depth: 0,
      },
    ]);
  });

  it("fails with the actual value", () => {
    const result = explain({ numeric_state: { value: "health.system.p95_latency_ms", above: 900 } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]).toMatchObject({ passed: false, actual: "700", expected: "above 900" });
  });

  it("says a non-numeric value never matches", () => {
    const result = explain({ numeric_state: { value: "trigger.payload.severity", below: 1 } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]?.actual).toContain('"high" (not a number');
  });

  it("reports an expression that cannot be evaluated", () => {
    const result = explain({ numeric_state: { value: "trigger.payload ==", above: 1 } });
    expect(result.passed).toBeUndefined();
    expect(result.error).toBeTruthy();
    expect(result.clauses[0]?.error).toBeTruthy();
  });
});

describe("explainCondition: time", () => {
  it("passes and names the clock, timezone and local time", () => {
    const result = explain({
      time: { after: "09:00", before: "17:00", timezone: "Europe/Berlin" },
    });
    expect(result.passed).toBe(true);
    expect(result.clauses[0]).toMatchObject({
      passed: true,
      actual: "Tue 15:30 (Europe/Berlin)",
      expected: "from 09:00 to 17:00 (Europe/Berlin)",
    });
    expect(result.clauses[0]?.detail).toContain("the current time (2026-01-06T14:30:00.000Z)");
    expect(result.clauses[0]?.detail).toContain("Europe/Berlin timezone");
  });

  it("fails outside an overnight window and says why", () => {
    const result = explain({ time: { after: "22:00", before: "06:00" } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]).toMatchObject({
      actual: "Tue 14:30 (UTC)",
      expected: "from 22:00 to 06:00 (across midnight) (UTC)",
    });
    expect(result.clauses[0]?.detail).toContain("outside the window");
  });

  it("fails on a weekday that is not allowed", () => {
    const result = explain({ time: { weekday: [6, 0] } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]?.expected).toBe("on Sun, Sat (UTC)");
    expect(result.clauses[0]?.detail).toContain("weekday is not allowed");
  });
});

describe("explainCondition: state", () => {
  it("passes with the actual status and how long it held", () => {
    const result = explain({
      state: { entity: "sys-1", status: "unhealthy", for: { minutes: 1 } },
    });
    expect(result.passed).toBe(true);
    expect(result.clauses[0]).toMatchObject({
      expression: 'System "sys-1" is unhealthy for at least 1m',
      actual: '"unhealthy" for 2m',
      expected: "unhealthy for at least 1m",
    });
  });

  it("fails on the wrong status with the actual status", () => {
    const result = explain({ state: { entity: "sys-2", status: "unhealthy" } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]).toMatchObject({ actual: '"healthy" for 1h', expected: "unhealthy" });
  });

  it("fails when the status has not held long enough", () => {
    const result = explain({
      state: { entity: "sys-1", status: "unhealthy", for: { minutes: 5 } },
    });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]?.detail).toContain("not held it long enough");
  });

  it("fails when the system has no health data", () => {
    const result = explain({ state: { entity: "nope", status: "healthy" } });
    expect(result.passed).toBe(false);
    expect(result.clauses[0]?.actual).toBe("(no health data for this system)");
  });
});

describe("explainCondition: text", () => {
  it("keeps a bare text condition flat, one line per && part", () => {
    const result = explain('trigger.payload.severity == "low" && trigger.payload.open == true');
    expect(result.passed).toBe(false);
    expect(result.clauses).toHaveLength(2);
    expect(result.clauses[0]).toMatchObject({ passed: false, actual: '"high"', depth: 0 });
  });
});

describe("explainCondition: nesting", () => {
  const nested: Condition = {
    and: [
      { numeric_state: { value: "trigger.payload.latency", above: 500 } },
      {
        or: [
          { state: { entity: "sys-2", status: "unhealthy" } },
          { not: 'trigger.payload.severity == "high"' },
        ],
      },
    ],
  };

  it("heads each group and indents its parts", () => {
    const result = explain(nested);
    expect(result.passed).toBe(false);
    expect(
      result.clauses.map((c) => [c.depth, c.expression, c.passed, c.actual]),
    ).toEqual([
      [0, "All of these must hold", false, "1 of 2 hold"],
      [1, "trigger.payload.latency is above 500", true, "750"],
      [1, "At least one of these must hold", false, "0 of 2 hold"],
      [2, 'System "sys-2" is unhealthy', false, '"healthy" for 1h'],
      [2, "Not: the part below must NOT hold", false, "it holds"],
      [3, 'trigger.payload.severity == "high"', true, '"high"'],
    ]);
  });

  it("breaks a nested text condition into its && parts under a heading", () => {
    const result = explain({ or: ['trigger.payload.open == true && trigger.payload.latency > 1000'] });
    expect(result.clauses.map((c) => [c.depth, c.passed])).toEqual([
      [0, false],
      [1, false],
      [2, true],
      [2, false],
    ]);
  });

  it("ignores an error the evaluator would never reach (short-circuit)", () => {
    const result = explain({ or: ["trigger.payload.open == true", "trigger.payload =="] });
    expect(result.passed).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.clauses[2]?.error).toBeTruthy();
  });

  it("fails on an error the evaluator reaches first", () => {
    const result = explain({ and: ["trigger.payload ==", "false"] });
    expect(result.passed).toBeUndefined();
    expect(result.error).toBeTruthy();
  });
});

describe("explainCondition: parity with evaluateCondition", () => {
  afterEach(() => {
    setSystemTime();
  });

  const cases: Array<[string, Condition]> = [
    ["text pass", "trigger.payload.open == true"],
    ["text fail", 'trigger.payload.severity == "low"'],
    ["numeric pass", { numeric_state: { value: 10, above: 5 } }],
    ["numeric fail", { numeric_state: { value: "trigger.payload.latency", below: 100 } }],
    ["numeric non-number", { numeric_state: { value: "trigger.payload.severity", above: 0 } }],
    ["time window pass", { time: { after: "14:00", before: "15:00" } }],
    ["time window fail", { time: { after: "15:00" } }],
    ["time before fail", { time: { before: "14:30" } }],
    ["time overnight", { time: { after: "22:00", before: "06:00", timezone: "Asia/Tokyo" } }],
    ["time weekday", { time: { weekday: [2], timezone: "Pacific/Kiritimati" } }],
    ["state pass", { state: { entity: "sys-1", status: "unhealthy" } }],
    ["state dwell fail", { state: { entity: "sys-1", status: "unhealthy", for: { hours: 1 } } }],
    ["state missing", { state: { entity: "x", status: "healthy" } }],
    ["and", { and: ["true", { numeric_state: { value: 1, below: 2 } }] }],
    ["or", { or: ["false", { state: { entity: "sys-2", status: "healthy" } }] }],
    ["not", { not: { time: { weekday: [0] } } }],
    [
      "deep",
      { not: { or: [{ and: ["true", "false"] }, { not: { numeric_state: { value: 3, above: 1, below: 2 } } }] } },
    ],
  ];

  for (const [name, condition] of cases) {
    it(name, () => {
      setSystemTime(NOW);
      const expected = evaluateCondition(condition, scope, filters);
      const result = explainCondition({ condition, scope, filters, clock });
      expect(result.passed).toBe(expected);
      // The engine's read-tracking view must not change the verdict.
      expect(
        evaluateCondition(condition, trackScopeReads(scope).view, filters),
      ).toBe(expected);
    });
  }
});

describe("formatDuration", () => {
  it("formats compound durations", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(90_000)).toBe("1m 30s");
    expect(formatDuration(90_061_000)).toBe("1d 1h 1m 1s");
  });
});
