import { describe, expect, it } from "bun:test";
import {
  connectionTestResultSchema,
  runConnectionTest,
  toConnectionTestResult,
} from "./connection-test";
import { defineMessages } from "./text";

const messages = defineMessages({
  plugin: { pluginId: "demo" },
  messages: { fine: "Connected." },
});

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
    expect(result.message).toBe("Connection refused.");
    expect(result.details).toBe("ECONNREFUSED");
  });
});

describe("a failed test never shows a system code", () => {
  const codes = ["getaddrinfo ENOTFOUND jira.example.com", "connect ECONNREFUSED 10.0.0.1:443", "read ECONNRESET"];

  it("words a code that was thrown or returned, and keeps it under details", async () => {
    for (const raw of codes) {
      for (const test of [
        () => Promise.reject(new Error(raw)),
        () => ({ ok: false, message: raw }),
      ]) {
        const result = await runConnectionTest({ test });
        expect(result.message).not.toMatch(/\bE[A-Z]{4,}\b|getaddrinfo/);
        expect(result.details).toBe(raw);
      }
    }
  });

  it("leaves a sentence of the contributor alone", async () => {
    const result = await runConnectionTest({
      test: () => ({ ok: false, message: "Jira timed out after 10 seconds. Check the address." }),
    });
    expect(result.message).toBe("Jira timed out after 10 seconds. Check the address.");
    expect(result.details).toBeUndefined();
  });
});
