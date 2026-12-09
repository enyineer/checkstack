import { describe, expect, it } from "bun:test";
import { computeReconnect } from "./reconnect-delay.logic";

describe("computeReconnect", () => {
  it("reconnects almost at once after a 1001 going-away close and keeps the backoff reset", () => {
    const result = computeReconnect({
      attempts: 5,
      closeCode: 1001,
      random: () => 0.5,
    });
    expect(result).toEqual({ delayMs: 500, nextAttempts: 0 });
  });

  it("keeps the 1001 delay under one second", () => {
    const result = computeReconnect({
      attempts: 0,
      closeCode: 1001,
      random: () => 0.999,
    });
    expect(result.delayMs).toBeLessThan(1000);
  });

  it("backs off exponentially for other closes and caps at 30 seconds", () => {
    expect(computeReconnect({ attempts: 0, closeCode: 1006 })).toEqual({
      delayMs: 1000,
      nextAttempts: 1,
    });
    expect(computeReconnect({ attempts: 3, closeCode: 1006 }).delayMs).toBe(8000);
    expect(computeReconnect({ attempts: 10, closeCode: 1000 }).delayMs).toBe(30_000);
  });
});
