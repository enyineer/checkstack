import { describe, expect, it } from "bun:test";
import type { EnvelopeCollectorInfo } from "@checkstack/healthcheck-common";
import { RUN_FAILURE_SUMMARY_MAX, summarizeRunFailure } from "./run-failure-summary";

const HTTP: EnvelopeCollectorInfo = {
  entryId: "http",
  label: "HTTP request",
  instanceLabel: "GET https://api/health",
  collectorId: "healthcheck-http.request",
  contract: {
    hasCustomResults: false,
    assertable: [
      { field: "statusCode", label: "Status code", kind: "number", operators: ["equals"] },
    ],
  } as unknown as EnvelopeCollectorInfo["contract"],
};

const runWith = (entry: Record<string, unknown>) => ({
  status: "unhealthy",
  message: "Check failed: boom",
  metadata: { collectors: { http: entry } },
});

describe("summarizeRunFailure", () => {
  it("says a failed rule with the field's name, like the run itself", () => {
    const summary = summarizeRunFailure({
      result: runWith({
        _assertionFailed: "statusCode equals 200 (got 503)",
        _assertions: [
          {
            key: "k",
            ruleId: "r1",
            field: "statusCode",
            operator: "equals",
            value: "200",
            valueType: "number",
            actual: "503",
            passed: false,
            state: "fail",
          },
        ],
      }),
      collectors: [HTTP],
    });
    expect(summary).toBe("GET https://api/health: status code 503, expected 200");
  });

  it("reads an old run that saved only its failure line", () => {
    const result = runWith({ _assertionFailed: "statusCode equals 200" });
    expect(summarizeRunFailure({ result, collectors: [HTTP] })).toBe(
      "GET https://api/health: status code: expected 200",
    );
    // The collector is gone: the key is read as words, never shown raw.
    expect(summarizeRunFailure({ result })).toBe("Status code: expected 200");
    expect(
      summarizeRunFailure({ result: runWith({ _assertionFailed: "statusCode equals 200 (got 503)" }) }),
    ).toBe("Status code 503, expected 200");
  });

  it("says why the item could not complete", () => {
    expect(
      summarizeRunFailure({
        result: runWith({ _collectorError: "connect ECONNREFUSED" }),
        collectors: [HTTP],
      }),
    ).toBe("GET https://api/health could not complete: connection refused");
  });

  it("says a runtime's own error text in the words of the runs", () => {
    const error = "ECONNREFUSED: Unable to connect. Is the computer able to access the url?";
    expect(summarizeRunFailure({ result: { error } })).toBe("connection refused");
  });

  it("uses the message, then the metadata error, then the run's own error", () => {
    expect(summarizeRunFailure({ result: { error: "timeout" } })).toBe("no answer in time");
    expect(summarizeRunFailure({ result: { metadata: { error: "dns failed" } } })).toBe("dns failed");
    expect(summarizeRunFailure({ result: { message: "Check failed: x" } })).toBe("x");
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
