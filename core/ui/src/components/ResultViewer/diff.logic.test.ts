import { describe, expect, it } from "bun:test";
import type { ResultEnvelope } from "@checkstack/common";
import { comparisonSentence, diffResultEnvelopes, diffValues } from "./diff.logic";

const envelope = (overrides: Partial<ResultEnvelope>): ResultEnvelope => ({
  verdict: "passed",
  summary: "ok",
  sections: [],
  ...overrides,
});

describe("diffValues", () => {
  it("reports added, removed and changed leaves", () => {
    const { changes, truncated } = diffValues({
      before: { a: 1, b: [1, 2], c: { d: "x" } },
      after: { a: 2, b: [1], c: { d: "x", e: true } },
    });
    expect(truncated).toBe(false);
    expect(changes).toEqual([
      { path: "$.a", change: "changed", before: 1, after: 2 },
      { path: "$.b[1]", change: "removed", before: 2 },
      { path: "$.c.e", change: "added", after: true },
    ]);
  });

  it("treats a type change as one change", () => {
    expect(diffValues({ before: { a: [1] }, after: { a: { x: 1 } } }).changes).toEqual([
      { path: "$.a", change: "changed", before: [1], after: { x: 1 } },
    ]);
  });

  it("stops at maxChanges", () => {
    const before = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i]));
    const after = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i + 1]));
    const result = diffValues({ before, after, maxChanges: 5 });
    expect(result.changes).toHaveLength(5);
    expect(result.truncated).toBe(true);
  });
});

describe("diffResultEnvelopes", () => {
  const before = envelope({
    verdict: "passed",
    durationMs: 100,
    sections: [
      { kind: "body", id: "body", label: "Body", contentType: "application/json", text: '{"status":"ok","n":1}', byteLength: 21 },
      { kind: "headers", id: "headers", label: "Headers", entries: [["Content-Type", "application/json"], ["X-Old", "1"]] },
      { kind: "value", id: "gone", label: "Gone", value: 1 },
    ],
    rules: [{ ruleId: "r1", field: "statusCode", label: "Status code", operator: "equals", value: 200, state: "pass" }],
  });
  const after = envelope({
    verdict: "failed",
    durationMs: 250,
    sections: [
      { kind: "body", id: "body", label: "Body", contentType: "application/json", text: '{"status":"down","n":1}', byteLength: 23 },
      { kind: "headers", id: "headers", label: "Headers", entries: [["content-type", "text/plain"], ["X-New", "2"]] },
      { kind: "stream", id: "log", label: "Log", stream: "log", text: "x" },
    ],
    rules: [{ ruleId: "r1", field: "statusCode", label: "Status code", operator: "equals", value: 200, state: "fail" }],
  });

  const diff = diffResultEnvelopes({ before, after });

  it("reports the verdict and duration change", () => {
    expect(diff.verdict).toEqual({ before: "passed", after: "failed" });
    expect(diff.durationDeltaMs).toBe(150);
  });

  // The bars of the run show its timing; a second table of the same phases said nothing new.
  it("says the outcome and the speed in one sentence", () => {
    const compareLabel = "the last healthy run";
    expect(comparisonSentence({ diff: { verdict: { before: "passed", after: "failed" }, durationDeltaMs: 324 }, compareLabel })).toBe(
      "This run failed; the last healthy run passed and was 324 ms faster.",
    );
    expect(comparisonSentence({ diff: { durationDeltaMs: -1400 }, compareLabel })).toBe(
      "Same outcome; the last healthy run was 1.4 s slower.",
    );
    expect(comparisonSentence({ diff: { durationDeltaMs: 0.2 }, compareLabel })).toBeUndefined();
  });

  it("compares headers case-insensitively", () => {
    expect(diff.headers).toEqual([
      { sectionId: "headers", name: "content-type", change: "changed", before: "application/json", after: "text/plain" },
      { sectionId: "headers", name: "x-old", change: "removed", before: "1" },
      { sectionId: "headers", name: "x-new", change: "added", after: "2" },
    ]);
  });

  it("diffs parsed bodies by path", () => {
    expect(diff.values).toEqual([
      { sectionId: "body", sectionLabel: "Body", path: "$.status", change: "changed", before: "ok", after: "down" },
    ]);
  });

  it("lists sections added and removed", () => {
    expect(diff.sections).toEqual([
      { id: "gone", label: "Gone", change: "removed" },
      { id: "log", label: "Log", change: "added" },
    ]);
  });

  it("lists rule outcome flips", () => {
    expect(diff.rules).toEqual([{ ruleId: "r1", label: "Status code is 200", before: "pass", after: "fail" }]);
  });
});
