import { describe, it, expect } from "bun:test";
import { extractNumericField } from "./numeric-field";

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
