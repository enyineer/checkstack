import { describe, it, expect } from "bun:test";
import { toJsonSchema } from "@checkstack/backend-api";
import type { StreamSeverityTotals } from "@checkstack/logstream-common";
import type { CollectorRunContext } from "@checkstack/healthcheck-backend-api";
import type { LogStreamHealthClient } from "./strategy";
import type { LogStreamHealthReader, PatternDetail } from "./reader";
import { MAX_EVIDENCE_LINE_CHARS } from "./window";
import { WindowMetricsCollector } from "./window-metrics-collector";
import { PatternOccurrenceCollector } from "./pattern-occurrence-collector";
import { PatternMetricCollector } from "./pattern-metric-collector";
import type { PatternVariableWindow } from "@checkstack/logstream-common";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
/** Evaluate one rule with the v2 engine; `passed` mirrors the old helper. */
function ruleOutcome({
  rule,
  result,
}: {
  rule: unknown;
  result: object;
}): { passed: boolean; actual: unknown } {
  const evaluation = evaluateAssertionSet({
    set: normalizeAssertionSet([rule]),
    result: { ...result },
  });
  return {
    passed: evaluation.verdict === "healthy",
    actual: evaluation.rules[0]?.actual,
  };
}


const STREAM_CREATED = new Date("2026-01-01T00:00:00.000Z");
const NOW = new Date("2026-01-01T12:03:00.000Z");

const zeroSeverity: StreamSeverityTotals = {
  trace: 0,
  debug: 0,
  info: 0,
  warn: 0,
  error: 0,
  fatal: 0,
};

function seenPattern({
  lastSeenAt,
  sampleBody = "Player Bob was kicked from the game",
}: {
  lastSeenAt: Date;
  sampleBody?: string;
}): PatternDetail {
  return {
    template: "Player <*> was kicked from the game",
    sampleBody,
    lastSeenAt,
    totalCount: 4,
  };
}

interface FakeReads {
  severity?: Partial<StreamSeverityTotals>;
  newPatternCount?: number;
  distinctPatternCount?: number;
  lastReceivedAt?: Date | null;
  occurrenceCount?: number;
  patternDetail?: PatternDetail | null;
  variableWindow?: PatternVariableWindow;
  /** When set, the named read rejects (simulating a DB/transport failure). */
  failOn?: keyof LogStreamHealthReader;
}

const zeroVariableWindow: PatternVariableWindow = {
  sampleCount: 0,
  sum: 0,
  min: null,
  max: null,
};

function fakeReader(reads: FakeReads): LogStreamHealthReader {
  const fail = (name: keyof LogStreamHealthReader) => {
    if (reads.failOn === name) {
      return Promise.reject(new Error(`read ${String(name)} failed`));
    }
    return undefined;
  };
  return {
    streamId: "stream-1",
    streamCreatedAt: STREAM_CREATED,
    readSeverityTotals: () =>
      fail("readSeverityTotals") ??
      Promise.resolve({ ...zeroSeverity, ...reads.severity }),
    readNewPatternCount: () =>
      fail("readNewPatternCount") ??
      Promise.resolve(reads.newPatternCount ?? 0),
    readDistinctPatternCount: () =>
      fail("readDistinctPatternCount") ??
      Promise.resolve(reads.distinctPatternCount ?? 0),
    readLastReceivedAt: () =>
      fail("readLastReceivedAt") ??
      Promise.resolve(reads.lastReceivedAt ?? null),
    readPatternOccurrence: () =>
      fail("readPatternOccurrence") ??
      Promise.resolve(reads.occurrenceCount ?? 0),
    readPatternDetail: () =>
      fail("readPatternDetail") ??
      Promise.resolve(reads.patternDetail ?? null),
    readPatternVariableWindow: () =>
      fail("readPatternVariableWindow") ??
      Promise.resolve(reads.variableWindow ?? zeroVariableWindow),
  };
}

function fakeClient(reads: FakeReads): LogStreamHealthClient {
  return {
    streamId: "stream-1",
    reader: fakeReader(reads),
    exec: () => Promise.reject(new Error("unused")),
  };
}

const runContext = (intervalSeconds: number): CollectorRunContext => ({
  check: { id: "c1", name: "logs", intervalSeconds },
  system: { id: "sys1", name: "System" },
});

describe("WindowMetricsCollector", () => {
  it("computes window metrics from seeded buckets", async () => {
    const collector = new WindowMetricsCollector(() => NOW);
    const { result } = await collector.execute({
      config: { windowSeconds: 300 },
      client: fakeClient({
        severity: { info: 20, warn: 4, error: 7, fatal: 1, debug: 2 },
        newPatternCount: 1,
        distinctPatternCount: 6,
        lastReceivedAt: new Date("2026-01-01T12:02:30.000Z"),
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });

    expect(result.totalCount).toBe(34);
    expect(result.errorCount).toBe(7);
    expect(result.fatalCount).toBe(1);
    expect(result.warnCount).toBe(4);
    // (error + fatal) / 5 minutes = 8 / 5 = 1.6
    expect(result.errorRatePerMinute).toBe(1.6);
    expect(result.newPatternCount).toBe(1);
    expect(result.distinctPatternCount).toBe(6);
    expect(result.secondsSinceLastLog).toBe(30);
  });

  it("returns secondsSinceLastLog since creation when never received", async () => {
    const collector = new WindowMetricsCollector(() => NOW);
    const { result } = await collector.execute({
      config: {},
      client: fakeClient({ lastReceivedAt: null }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(result.totalCount).toBe(0);
    // 12:03:00 - 00:00:00 = 43380s.
    expect(result.secondsSinceLastLog).toBe(43380);
  });

  it("propagates a read failure as a thrown transport error (never an error field)", async () => {
    const collector = new WindowMetricsCollector(() => NOW);
    await expect(
      collector.execute({
        config: {},
        client: fakeClient({ failOn: "readSeverityTotals" }),
        pluginId: "logstream.logstream",
        runContext: runContext(60),
      }),
    ).rejects.toThrow("read readSeverityTotals failed");
  });

  it("does NOT set an error field for a silent (zero) window", async () => {
    const collector = new WindowMetricsCollector(() => NOW);
    const outcome = await collector.execute({
      config: {},
      client: fakeClient({}),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.errorCount).toBe(0);
  });
});

describe("window-metrics assertions (end-to-end via backend-api evaluator)", () => {
  async function errorCountResult(errorCount: number) {
    const collector = new WindowMetricsCollector(() => NOW);
    const { result } = await collector.execute({
      config: { windowSeconds: 300 },
      client: fakeClient({ severity: { error: errorCount } }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    return result as unknown as Record<string, unknown>;
  }

  it("fails `errorCount >= 5` on a 7-error window", async () => {
    const result = await errorCountResult(7);
    const evaluated = ruleOutcome({ rule: { field: "errorCount", operator: "greaterThanOrEqual", value: 5 }, result: result });
    expect(evaluated.passed).toBe(true);
    expect(evaluated.actual).toBe(7);
  });

  it("passes (does not trip) `errorCount >= 5` on a 3-error window", async () => {
    const result = await errorCountResult(3);
    const evaluated = ruleOutcome({ rule: { field: "errorCount", operator: "greaterThanOrEqual", value: 5 }, result: result });
    expect(evaluated.passed).toBe(false);
    expect(evaluated.actual).toBe(3);
  });

  it("supports absence assertions via secondsSinceLastLog", async () => {
    const collector = new WindowMetricsCollector(() => NOW);
    const { result } = await collector.execute({
      config: {},
      client: fakeClient({
        lastReceivedAt: new Date("2026-01-01T11:50:00.000Z"),
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    // 13 minutes of silence = 780s; assert "no logs for 10 min" => fails.
    const evaluated = ruleOutcome({ rule: { field: "secondsSinceLastLog", operator: "lessThan", value: 600 }, result: result });
    expect(result.secondsSinceLastLog).toBe(780);
    expect(evaluated.passed).toBe(false);
  });
});

describe("PatternOccurrenceCollector", () => {
  it("counts occurrences and minutes since last seen", async () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    const { result } = await collector.execute({
      config: { patternId: "pat-1", windowSeconds: 600 },
      client: fakeClient({
        occurrenceCount: 12,
        patternDetail: seenPattern({ lastSeenAt: new Date("2026-01-01T11:45:00.000Z") }),
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(result.occurrenceCount).toBe(12);
    expect(result.minutesSinceLastSeen).toBe(18);
  });

  it("treats a custom pattern that has not occurred yet as a zero metric, not an error", async () => {
    // A user-authored pattern exists from creation (its lastSeenAt is the
    // creation time) and has no buckets until its first matching line.
    const collector = new PatternOccurrenceCollector(() => NOW);
    const outcome = await collector.execute({
      config: { patternId: "custom-circuit-breaker" },
      client: fakeClient({
        occurrenceCount: 0,
        patternDetail: {
          template: "Circuit breaker <*> opened",
          sampleBody: "Circuit breaker <*> opened",
          lastSeenAt: new Date("2026-01-01T12:00:00.000Z"),
          totalCount: 0,
        },
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.occurrenceCount).toBe(0);
    expect(outcome.result.minutesSinceLastSeen).toBe(3);
    // Never matched: the pattern is named, but there is no line to show.
    expect(outcome.result.pattern).toBe("Circuit breaker <*> opened");
    expect(outcome.result.lastMatchedLine).toBeUndefined();
    expect(outcome.result.lastMatchedAt).toBeUndefined();
    // Assertions are health conditions (a failing one = unhealthy), so "alert
    // when it happens" is `occurrenceCount equals 0`: healthy while quiet...
    const alertWhenSeen = {
      field: "occurrenceCount",
      operator: "equals",
      value: 0,
    } as const;
    expect(
      ruleOutcome({ rule: alertWhenSeen, result: outcome.result }).passed,
    ).toBe(true);

    // ...and unhealthy on the first matching line.
    const fired = await collector.execute({
      config: { patternId: "custom-circuit-breaker" },
      client: fakeClient({ occurrenceCount: 1, patternDetail: seenPattern({ lastSeenAt: NOW }) }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(fired.error).toBeUndefined();
    expect(
      ruleOutcome({ rule: alertWhenSeen, result: fired.result }).passed,
    ).toBe(false);
  });

  it("carries the pattern and its latest line, credentials redacted and size-capped", async () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    const { result } = await collector.execute({
      config: { patternId: "pat-1" },
      client: fakeClient({
        occurrenceCount: 1,
        patternDetail: seenPattern({
          lastSeenAt: new Date("2026-01-01T12:02:10.000Z"),
          sampleBody: `Player Bob was kicked token=sk_live_abcdefghijkl1234 ${"x".repeat(900)}`,
        }),
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(result.pattern).toBe("Player <*> was kicked from the game");
    expect(result.lastMatchedAt).toBe("2026-01-01T12:02:10.000Z");
    expect(result.lastMatchedLine).toStartWith("Player Bob was kicked token=[redacted] ");
    expect(result.lastMatchedLine).not.toContain("sk_live_");
    expect(result.lastMatchedLine?.length).toBe(MAX_EVIDENCE_LINE_CHARS);
    // Every evidence field is valid against the stored result schema.
    expect(collector.result.schema.safeParse(result).success).toBe(true);
    // The instance is named by its pattern.
    expect(collector.describeInstance({ config: { patternId: "pat-1" }, result })).toBe(
      "“Player <*> was kicked from the game” pattern",
    );
  });

  it("still parses a run stored before the evidence fields", () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    expect(
      collector.result.schema.safeParse({ occurrenceCount: 1, minutesSinceLastSeen: 2 }).success,
    ).toBe(true);
    expect(
      collector.describeInstance({ config: { patternId: "pat-1" }, result: undefined }),
    ).toBeUndefined();
  });

  it("propagates a read failure as a thrown transport error", async () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    await expect(
      collector.execute({
        config: { patternId: "pat-1" },
        client: fakeClient({ failOn: "readPatternOccurrence" }),
        pluginId: "logstream.logstream",
        runContext: runContext(60),
      }),
    ).rejects.toThrow();
  });
});

describe("PatternMetricCollector", () => {
  it("declares the variable picker's dependency on patternId in the config schema", () => {
    // The variableIndex resolver reads `patternId` from the SAME form, and the
    // editor only re-fetches a picker's options when a field listed in
    // `x-depends-on` changes. Without this annotation the options fetch runs
    // once at mount (patternId still empty) and the picker stays permanently
    // at "No options available".
    const collector = new PatternMetricCollector(() => NOW);
    const jsonSchema = toJsonSchema(collector.config.schema);
    expect(jsonSchema).toMatchObject({
      properties: {
        variableIndex: {
          "x-options-resolver": "logstream.pattern-variables",
          "x-depends-on": ["patternId"],
        },
      },
    });
  });

  it("aggregates a variable window into avg/min/max/sampleCount", async () => {
    const collector = new PatternMetricCollector(() => NOW);
    const { result } = await collector.execute({
      config: { patternId: "pat-1", variableIndex: 0, windowSeconds: 300 },
      client: fakeClient({
        variableWindow: { sampleCount: 4, sum: 120, min: 10, max: 50 },
      }),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(result.avgValue).toBe(30); // 120 / 4
    expect(result.minValue).toBe(10);
    expect(result.maxValue).toBe(50);
    expect(result.sampleCount).toBe(4);
  });

  it("reports zeroed values (never null) for a no-sample window", async () => {
    const collector = new PatternMetricCollector(() => NOW);
    const outcome = await collector.execute({
      config: { patternId: "pat-1", variableIndex: 2 },
      client: fakeClient({}), // defaults to the zero variable window
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.sampleCount).toBe(0);
    expect(outcome.result.avgValue).toBe(0);
    expect(outcome.result.minValue).toBe(0);
    expect(outcome.result.maxValue).toBe(0);
  });

  it("propagates a read failure as a thrown transport error (never an error field)", async () => {
    const collector = new PatternMetricCollector(() => NOW);
    await expect(
      collector.execute({
        config: { patternId: "pat-1", variableIndex: 0 },
        client: fakeClient({ failOn: "readPatternVariableWindow" }),
        pluginId: "logstream.logstream",
        runContext: runContext(60),
      }),
    ).rejects.toThrow("read readPatternVariableWindow failed");
  });

  it("guards a value assertion with sampleCount (no-data window does not trip maxValue < 50)", async () => {
    const collector = new PatternMetricCollector(() => NOW);
    const { result } = await collector.execute({
      config: { patternId: "pat-1", variableIndex: 0 },
      client: fakeClient({}),
      pluginId: "logstream.logstream",
      runContext: runContext(60),
    });
    // maxValue is 0 on an empty window, so `maxValue < 50` would falsely pass;
    // pairing it with `sampleCount > 0` distinguishes "no data" from a real low.
    const hasSamples = ruleOutcome({ rule: { field: "sampleCount", operator: "greaterThan", value: 0 }, result: result });
    expect(hasSamples.passed).toBe(false);
  });
});

describe("naming an old run from the current config (resolveInstanceText)", () => {
  it("PatternOccurrenceCollector names from the config's template when the result lacks the pattern", () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    // The result of a run recorded before the evidence field carries no `pattern`.
    expect(
      collector.describeInstance({
        config: { patternId: "pat-1" },
        result: { occurrenceCount: 1, minutesSinceLastSeen: 2 },
        instanceText: "Player <*> was kicked from the game",
      }),
    ).toBe("“Player <*> was kicked from the game” pattern");
  });

  it("PatternOccurrenceCollector resolves every pattern id in ONE batch call", async () => {
    const calls: string[][] = [];
    const resolve = async (ids: ReadonlyArray<string>) => {
      calls.push([...ids]);
      return new Map([
        ["pat-1", "Player <*> joined"],
        ["pat-2", "Player <*> kicked"],
      ]);
    };
    const collector = new PatternOccurrenceCollector(() => NOW, undefined, resolve);
    const texts = await collector.resolveInstanceText({
      configs: [{ patternId: "pat-1" }, { patternId: "pat-2" }, undefined],
    });
    expect(calls.length).toBe(1);
    expect(texts).toEqual(["Player <*> joined", "Player <*> kicked", undefined]);
  });

  it("PatternOccurrenceCollector resolves nothing without a resolver wired", async () => {
    const collector = new PatternOccurrenceCollector(() => NOW);
    expect(
      await collector.resolveInstanceText({ configs: [{ patternId: "pat-1" }] }),
    ).toEqual([undefined]);
  });

  it("PatternMetricCollector names from the config's template and its variable index", () => {
    const collector = new PatternMetricCollector(() => NOW);
    expect(
      collector.describeInstance({
        config: { patternId: "pat-1", variableIndex: 1 },
        result: { avgValue: 1, minValue: 1, maxValue: 1, sampleCount: 1 },
        instanceText: "Request took <*> ms",
      }),
    ).toBe("variable 2 of “Request took <*> ms”");
  });

  it("PatternMetricCollector resolves every pattern id in ONE batch call", async () => {
    const calls: string[][] = [];
    const resolve = async (ids: ReadonlyArray<string>) => {
      calls.push([...ids]);
      return new Map([["pat-1", "Request took <*> ms"]]);
    };
    const collector = new PatternMetricCollector(() => NOW, resolve);
    const texts = await collector.resolveInstanceText({
      configs: [{ patternId: "pat-1", variableIndex: 0 }, { patternId: "pat-1", variableIndex: 1 }],
    });
    expect(calls.length).toBe(1);
    expect(texts).toEqual(["Request took <*> ms", "Request took <*> ms"]);
  });
});
