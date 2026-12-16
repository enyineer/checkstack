import { describe, expect, it } from "bun:test";
import { connectionTestResultSchema, formatTestDuration, rejectionToResult } from "./connection-test.logic";

describe("connectionTestResultSchema", () => {
  it("accepts a result with and without the optional fields", () => {
    expect(connectionTestResultSchema.safeParse({ ok: true, message: "Connected" }).success).toBe(true);
    expect(
      connectionTestResultSchema.safeParse({ ok: false, message: "x", details: "stack", durationMs: 12 }).success,
    ).toBe(true);
  });

  it("rejects a result without a message or with a negative duration", () => {
    expect(connectionTestResultSchema.safeParse({ ok: true }).success).toBe(false);
    expect(connectionTestResultSchema.safeParse({ ok: true, message: "x", durationMs: -1 }).success).toBe(false);
  });
});

describe("formatTestDuration", () => {
  it("shows milliseconds under a second, seconds above", () => {
    expect(formatTestDuration({ durationMs: 850 })).toBe("850 ms");
    expect(formatTestDuration({ durationMs: 1250 })).toBe("1.2 s");
  });
});

describe("rejectionToResult", () => {
  it("turns a thrown error into a failed result", () => {
    expect(rejectionToResult({ error: new Error("boom") })).toEqual({ ok: false, message: "boom" });
    expect(rejectionToResult({ error: undefined }).message).toBe("The test could not be run.");
  });
});
