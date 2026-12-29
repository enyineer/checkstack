import { describe, it, expect } from "bun:test";
import {
  createTDigest,
  serializeTDigest,
  deserializeTDigest,
  pushValuesIntoState,
  tdigestStateFromValues,
  mergeTDigestStates,
  percentileFromState,
} from "./tdigest";

describe("serialize/deserialize", () => {
  it("round-trips an empty digest to []", () => {
    expect(serializeTDigest(createTDigest())).toEqual([]);
    expect(deserializeTDigest([]).toArray()).toEqual([]);
  });

  it("preserves percentiles across a round-trip", () => {
    const digest = createTDigest();
    for (let i = 1; i <= 100; i++) digest.push(i);
    const restored = deserializeTDigest(serializeTDigest(digest));
    expect(restored.percentile(0.95)).toBeGreaterThanOrEqual(90);
    expect(restored.percentile(0.95)).toBeLessThanOrEqual(100);
  });
});

describe("tdigestStateFromValues / pushValuesIntoState", () => {
  it("returns null for no samples", () => {
    expect(tdigestStateFromValues([])).toBeNull();
  });

  it("builds a digest whose p95 approximates the sample p95", () => {
    const state = tdigestStateFromValues(
      Array.from({ length: 100 }, (_, i) => i + 1),
    );
    const p95 = percentileFromState({ state, q: 0.95 });
    expect(p95).not.toBeNull();
    expect(p95!).toBeGreaterThanOrEqual(90);
    expect(p95!).toBeLessThanOrEqual(100);
  });

  it("folds new values into an existing state", () => {
    let state = tdigestStateFromValues([1, 2, 3]);
    state = pushValuesIntoState({ state, values: [100, 200, 300] });
    const median = percentileFromState({ state, q: 0.5 });
    expect(median).not.toBeNull();
    // Nearest rank: the third of {1,2,3,100,200,300}.
    expect(median).toBe(3);
  });

  it("starts fresh when the existing state is null/empty", () => {
    const state = pushValuesIntoState({ state: null, values: [5, 5, 5] });
    expect(percentileFromState({ state, q: 0.5 })).toBeCloseTo(5, 0);
  });
});

describe("mergeTDigestStates", () => {
  it("merges disjoint digests so the union p95 is approximated", () => {
    const a = tdigestStateFromValues(
      Array.from({ length: 50 }, (_, i) => i + 1),
    ); // 1..50
    const b = tdigestStateFromValues(
      Array.from({ length: 50 }, (_, i) => i + 51),
    ); // 51..100
    const merged = mergeTDigestStates([a, b]);
    const p95 = percentileFromState({ state: merged, q: 0.95 });
    expect(p95).not.toBeNull();
    expect(p95!).toBeGreaterThanOrEqual(90);
    expect(p95!).toBeLessThanOrEqual(100);
  });

  it("skips null/empty inputs and returns null when all are empty", () => {
    expect(mergeTDigestStates([])).toBeNull();
    expect(mergeTDigestStates([null, undefined, []])).toBeNull();
    const only = tdigestStateFromValues([10, 20, 30]);
    const merged = mergeTDigestStates([null, only, []]);
    expect(percentileFromState({ state: merged, q: 0.5 })).toBeCloseTo(20, 0);
  });
});

describe("percentileFromState", () => {
  it("returns null for an absent or empty digest", () => {
    expect(percentileFromState({ state: null, q: 0.95 })).toBeNull();
    expect(percentileFromState({ state: [], q: 0.95 })).toBeNull();
  });

  it.each([
    { name: "one slow run in an hour", samples: [[1, 59], [2000, 1]], q: 0.95, exact: 1 },
    { name: "two fast values", samples: [[1, 30], [2, 29], [5000, 1]], q: 0.95, exact: 2 },
    { name: "a day of equal runs", samples: [[1, 1439], [5000, 1]], q: 0.95, exact: 1 },
    { name: "exactly 95 percent fast", samples: [[1, 19], [2000, 1]], q: 0.95, exact: 1 },
    { name: "ten percent slow", samples: [[1, 54], [2000, 6]], q: 0.95, exact: 2000 },
    { name: "the smallest value", samples: [[5, 3], [9, 1]], q: 0, exact: 5 },
    { name: "the largest value", samples: [[5, 3], [9, 1]], q: 1, exact: 9 },
  ])("is exact when latencies repeat: $name", ({ samples, q, exact }) => {
    const values = samples.flatMap(([value, count]) => Array.from({ length: count! }, () => value!));
    expect(percentileFromState({ state: tdigestStateFromValues(values), q })).toBe(exact);
    // The hourly aggregate folds one run at a time.
    let state: number[] = [];
    for (const value of values) state = pushValuesIntoState({ state, values: [value] });
    expect(percentileFromState({ state, q })).toBe(exact);
  });

  it("stays close for spread-out values, also after merging", () => {
    const values = Array.from({ length: 20_000 }, (_, i) => ((i * 7919) % 20_000) + 1);
    const half = values.length / 2;
    const merged = mergeTDigestStates([
      tdigestStateFromValues(values.slice(0, half)),
      tdigestStateFromValues(values.slice(half)),
    ]);
    for (const q of [0.5, 0.95, 0.99]) {
      const estimate = percentileFromState({ state: merged, q });
      expect(Math.abs(estimate! - q * values.length)).toBeLessThan(values.length * 0.015);
    }
  });
});
