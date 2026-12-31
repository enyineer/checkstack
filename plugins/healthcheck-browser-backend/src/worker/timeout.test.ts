import { describe, expect, it } from "bun:test";
import { withTimeout } from "./timeout";

describe("withTimeout", () => {
  it("returns the value of a call that finishes in time", async () => {
    expect(await withTimeout({ run: async () => 5, ms: 100, fallback: 0 })).toBe(5);
  });

  it("returns the fallback for a call that never finishes", async () => {
    const started = performance.now();
    expect(await withTimeout({ run: () => new Promise<number>(() => {}), ms: 50, fallback: -1 })).toBe(-1);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("returns the fallback for a call that throws", async () => {
    expect(
      await withTimeout({
        run: async () => {
          throw new Error("closed");
        },
        ms: 100,
        fallback: "x",
      }),
    ).toBe("x");
  });
});
