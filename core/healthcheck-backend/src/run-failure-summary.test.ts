import { describe, expect, it } from "bun:test";
import {
  RUN_FAILURE_SUMMARY_MAX,
  summarizeRunFailure,
} from "./run-failure-summary";

describe("summarizeRunFailure", () => {
  it("prefers a collector's failed assertion", () => {
    expect(
      summarizeRunFailure({
        result: {
          message: "Check failed: boom",
          metadata: {
            collectors: {
              http: {
                _assertionFailed: "statusCode equals 200 (got 503)",
                _collectorError: undefined,
              },
            },
          },
        },
      }),
    ).toBe("Assertion failed: statusCode equals 200 (got 503)");
  });

  it("falls back to a collector transport error", () => {
    expect(
      summarizeRunFailure({
        result: {
          metadata: {
            collectors: { tcp: { _collectorError: "connect ECONNREFUSED" } },
          },
        },
      }),
    ).toBe("connection refused");
  });

  it("says a runtime's own error text in the words of the runs", () => {
    const error =
      "ECONNREFUSED: Unable to connect. Is the computer able to access the url?";
    expect(summarizeRunFailure({ result: { error } })).toBe(
      "connection refused",
    );
  });

  it("uses the run-level error, then metadata error, then message", () => {
    expect(summarizeRunFailure({ result: { error: "timeout" } })).toBe(
      "no answer in time",
    );
    expect(
      summarizeRunFailure({ result: { metadata: { error: "dns failed" } } }),
    ).toBe("dns failed");
    expect(
      summarizeRunFailure({ result: { message: "Check failed: x" } }),
    ).toBe("Check failed: x");
  });

  it("collapses whitespace and truncates to the schema limit", () => {
    const summary = summarizeRunFailure({
      result: { error: `line one\n  line two ${"x".repeat(400)}` },
    });
    expect(summary?.startsWith("line one line two")).toBe(true);
    expect(summary?.length).toBe(RUN_FAILURE_SUMMARY_MAX);
  });

  it("returns null when nothing explains the failure", () => {
    expect(summarizeRunFailure({ result: undefined })).toBeNull();
    expect(summarizeRunFailure({ result: { message: "  " } })).toBeNull();
  });
});
