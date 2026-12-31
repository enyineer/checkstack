import { describe, expect, it } from "bun:test";
import {
  collectorErrorOf,
  gradeCheckItem,
  worseCheckItemVerdict,
} from "./check-item-grade";
import { runToResultEnvelope } from "./run-envelope";

describe("gradeCheckItem", () => {
  it("fails an item that could not complete, without grading its rules", () => {
    let graded = false;
    const grade = gradeCheckItem({
      collectorError: "queue depth 42",
      gradeRules: () => {
        graded = true;
        return { verdict: "healthy" as const };
      },
    });
    expect(grade).toEqual({ verdict: "unhealthy", failureMessage: "queue depth 42" });
    expect(graded).toBe(false);
  });

  it("fails an item without a result", () => {
    const grade = gradeCheckItem({
      collectorError: undefined,
      hasResult: false,
      gradeRules: () => ({ verdict: "healthy" as const }),
    });
    expect(grade.verdict).toBe("unhealthy");
    expect(grade.failureMessage).toBe("Collector returned no result");
  });

  it("lets the rules decide a completed item", () => {
    const grade = gradeCheckItem({
      collectorError: undefined,
      gradeRules: () => ({ verdict: "degraded" as const, failureMessage: "Slow", extra: 1 }),
    });
    expect(grade).toEqual({
      verdict: "degraded",
      failureMessage: "Slow",
      rules: { verdict: "degraded", failureMessage: "Slow", extra: 1 },
    });
  });

  it("ranks verdicts", () => {
    expect(worseCheckItemVerdict("healthy", "degraded")).toBe("degraded");
    expect(worseCheckItemVerdict("unhealthy", "degraded")).toBe("unhealthy");
  });

  it("reads the stored collector error", () => {
    expect(collectorErrorOf({ _collectorError: "x" })).toBe("x");
    expect(collectorErrorOf({ _collectorError: "" })).toBeUndefined();
    expect(collectorErrorOf(undefined)).toBeUndefined();
  });
});

describe("runToResultEnvelope item errors", () => {
  it("carries a collector's error so Test now can grade it like the run", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        message: "Check failed: queue depth 42",
        metadata: {
          connected: true,
          collectors: {
            s1: { success: false, message: "queue depth 42", _collectorError: "queue depth 42" },
            s2: { success: true },
          },
        },
      },
      collectors: [
        { entryId: "s1", label: "TypeScript script" },
        { entryId: "s2", label: "TypeScript script" },
      ],
    });
    // The word the run list and its filter use for an item without a result.
    expect(envelope.verdict).toBe("transportFailure");
    // Two items of one collector read apart (numbered when nothing else
    // names them), and the headline says which one could not complete.
    expect(envelope.itemErrors).toEqual([
      { itemId: "s1", itemLabel: "TypeScript script #1", message: "queue depth 42" },
    ]);
    expect(envelope.summary).toBe("TypeScript script #1 could not complete: queue depth 42");
  });
});
