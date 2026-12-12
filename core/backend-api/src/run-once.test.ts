import { describe, expect, it } from "bun:test";
import { runOnce } from "./run-once";

describe("runOnce", () => {
  it("runs the function once and hands later callers the same promise", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stop = runOnce(async () => {
      calls += 1;
      await gate;
    });

    const first = stop();
    const second = stop();
    expect(second).toBe(first);
    release();
    await Promise.all([first, second]);
    await stop();
    expect(calls).toBe(1);
  });

  it("passes the first call's arguments through and does not retry a failure", async () => {
    const seen: string[] = [];
    const stop = runOnce(async (name: string) => {
      seen.push(name);
      throw new Error("boom");
    });
    await expect(stop("a")).rejects.toThrow("boom");
    await expect(stop("b")).rejects.toThrow("boom");
    expect(seen).toEqual(["a"]);
  });
});
