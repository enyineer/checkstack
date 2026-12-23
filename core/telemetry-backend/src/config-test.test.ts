import { describe, expect, it } from "bun:test";
import { runSourceConfigTest } from "./config-test";

function clock(values: number[]) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)] ?? 0;
}

describe("runSourceConfigTest", () => {
  it("keeps a passing result and measures the duration", async () => {
    const result = await runSourceConfigTest({
      run: async () => ({
        supported: true,
        ok: true,
        message: "Connection ok.",
        recordCounts: { logs: 2, metrics: 0, traces: 0 },
      }),
      now: clock([100, 142]),
    });
    expect(result).toEqual({
      supported: true,
      ok: true,
      message: "Connection ok.",
      recordCounts: { logs: 2, metrics: 0, traces: 0 },
      durationMs: 42,
    });
  });

  it("keeps an unsupported type as supported:false, ok:false", async () => {
    const result = await runSourceConfigTest({
      run: async () => ({
        supported: false,
        ok: false,
        message: "This source type has no pull connection test",
      }),
      now: clock([0, 1]),
    });
    expect(result).toMatchObject({ supported: false, ok: false });
    expect(result.durationMs).toBe(1);
  });

  it("turns a thrown error into a failed result", async () => {
    const result = await runSourceConfigTest({
      run: async () => {
        throw new Error("secret store unreachable");
      },
      now: clock([10, 15]),
    });
    expect(result).toEqual({
      supported: true,
      ok: false,
      message: "secret store unreachable",
      durationMs: 5,
    });
  });

  it("words a system code, thrown or returned", async () => {
    const raw = "connect ECONNREFUSED 10.0.0.1:9090";
    for (const run of [
      () => Promise.reject(new Error(raw)),
      async () => ({ supported: true, ok: false, message: raw }),
    ]) {
      const result = await runSourceConfigTest({ run });
      expect(result.message).not.toContain("ECONNREFUSED");
      expect(result).toMatchObject({ supported: true, ok: false, details: raw });
    }
  });
});
