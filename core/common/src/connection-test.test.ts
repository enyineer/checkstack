import { describe, expect, it } from "bun:test";
import {
  connectionTestResultSchema,
  runConnectionTest,
  toConnectionTestResult,
} from "./connection-test";
import { defineMessages } from "./text";

const messages = defineMessages({ pluginId: "demo" }, { fine: "Connected." });

describe("toConnectionTestResult", () => {
  it("resolves the message and keeps details and duration", () => {
    const result = toConnectionTestResult({
      outcome: { ok: true, message: messages.fine, details: "tls ok" },
      durationMs: 12,
    });
    expect(result).toEqual({
      ok: true,
      message: "Connected.",
      details: "tls ok",
      durationMs: 12,
    });
    expect(connectionTestResultSchema.safeParse(result).success).toBe(true);
  });

  it("prefers the duration the contributor measured", () => {
    expect(
      toConnectionTestResult({
        outcome: { ok: true, message: "x", durationMs: 3 },
        durationMs: 99,
      }).durationMs,
    ).toBe(3);
  });
});

describe("runConnectionTest", () => {
  it("measures the duration", async () => {
    let tick = 0;
    const result = await runConnectionTest({
      test: () => ({ ok: true, message: "fine" }),
      now: () => (tick += 40),
    });
    expect(result).toEqual({ ok: true, message: "fine", durationMs: 40 });
  });

  it("turns a throw into a failed result", async () => {
    const result = await runConnectionTest({
      test: () => {
        throw new Error("ECONNREFUSED");
      },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ECONNREFUSED");
  });
});
