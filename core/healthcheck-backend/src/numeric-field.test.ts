import { describe, it, expect } from "bun:test";
import { extractNumericField, numericFieldProblem } from "./numeric-field";

describe("extractNumericField", () => {
  it("reads top-level latencyMs", () => {
    expect(extractNumericField({ latencyMs: 123 }, "latencyMs")).toBe(123);
  });
  it("reads a collector field under result (the collectors map)", () => {
    const payload = {
      result: { http: { responseTimeMs: 250 } },
    };
    expect(extractNumericField(payload, "collectors.http.responseTimeMs")).toBe(
      250,
    );
    // the `collectors.` prefix is optional
    expect(extractNumericField(payload, "http.responseTimeMs")).toBe(250);
  });
  it("returns null for an absent / non-numeric path", () => {
    expect(extractNumericField({}, "latencyMs")).toBeNull();
    expect(extractNumericField({ result: {} }, "collectors.x.y")).toBeNull();
  });
});

describe("extractNumericField: a check item id with dots", () => {
  it("matches the id that is there", () => {
    expect(
      extractNumericField(
        { result: { "payments.api": { responseTimeMs: 12 } } },
        "collectors.payments.api.responseTimeMs",
      ),
    ).toBe(12);
  });
});

describe("numericFieldProblem", () => {
  it("accepts latencyMs and collector fields", () => {
    for (const field of ["latencyMs", "collectors.http.responseTimeMs", "http.responseTimeMs"]) {
      expect(numericFieldProblem({ field })).toBeUndefined();
    }
  });

  it("refuses names no completed check has, and says where percentiles are", () => {
    for (const field of ["p95LatencyMs", "avgLatencyMs", "latency", "collectors.http", "a..b"]) {
      expect(numericFieldProblem({ field })).toContain(`"${field}"`);
    }
    expect(numericFieldProblem({ field: "p95LatencyMs" })).toContain(
      "health.system.p95_latency_ms",
    );
  });
});
