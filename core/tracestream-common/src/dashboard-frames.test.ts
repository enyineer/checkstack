import { describe, expect, test } from "bun:test";
import { tracesToWallSummaryFrame } from "./dashboard-frames";

const trace = (rootSpanName: string) => ({
  traceId: rootSpanName,
  rootServiceName: "checkout",
  rootSpanName,
  startTs: new Date(0),
  durationMs: 1,
  spanCount: 1,
  errorSpanCount: 0,
  hasError: false,
  retained: true,
  lastSpanAt: new Date(0),
});

describe("tracesToWallSummaryFrame", () => {
  test("says which traces and groups are missing", () => {
    const traces = ["a", "b", "c"].map((name) => trace(name));
    expect(tracesToWallSummaryFrame({ traces, limit: 2, hasMore: true }).notice).toBe(
      "Counts the newest 3 traces only. 2 of 3 groups shown.",
    );
    expect(tracesToWallSummaryFrame({ traces, limit: 3, hasMore: false }).notice).toBeUndefined();
  });
});
