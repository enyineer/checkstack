import { describe, it, expect } from "bun:test";
import { createFlushLoop } from "./flush-loop";

describe("createFlushLoop", () => {
  it("coalesces concurrent flushNow calls into one in-flight cycle", async () => {
    let runs = 0;
    let resolveCycle: (() => void) | null = null;
    const loop = createFlushLoop({
      runCycle: () => {
        runs += 1;
        return new Promise<void>((resolve) => {
          resolveCycle = resolve;
        });
      },
      hasPending: () => false,
      intervalMs: 1000,
    });

    const a = loop.flushNow();
    const b = loop.flushNow();
    expect(a).toBe(b); // same in-flight promise
    expect(runs).toBe(1);

    resolveCycle!();
    await a;
  });

  it("runs a fresh cycle after the previous one settles", async () => {
    let runs = 0;
    const loop = createFlushLoop({
      runCycle: async () => {
        runs += 1;
      },
      hasPending: () => false,
      intervalMs: 1000,
    });

    await loop.flushNow();
    await loop.flushNow();
    expect(runs).toBe(2);
  });

  it("reports a failed cycle and keeps running", async () => {
    let runs = 0;
    const errors: unknown[] = [];
    const loop = createFlushLoop({
      runCycle: async () => {
        runs += 1;
        throw new Error("boom");
      },
      hasPending: () => false,
      intervalMs: 1000,
      onError: (error) => errors.push(error),
    });

    await loop.flushNow();
    await loop.flushNow();
    expect(runs).toBe(2);
    expect(errors).toEqual([new Error("boom"), new Error("boom")]);
  });

  it("start drives periodic cycles and stop halts them", async () => {
    let runs = 0;
    const loop = createFlushLoop({
      runCycle: async () => {
        runs += 1;
      },
      hasPending: () => false,
      intervalMs: 5,
    });

    loop.start();
    loop.start(); // idempotent - a second start does not add a timer
    await new Promise((resolve) => setTimeout(resolve, 30));
    loop.stop();
    const afterStop = runs;
    expect(afterStop).toBeGreaterThan(0);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runs).toBe(afterStop); // no further cycles after stop
  });

  it("drain also flushes what arrived while a cycle was in flight", async () => {
    const pending: string[] = ["first"];
    const written: string[] = [];
    let release: () => void = () => {};
    let gate: Promise<void> | null = new Promise<void>((resolve) => {
      release = resolve;
    });
    const loop = createFlushLoop({
      runCycle: async () => {
        const taken = pending.splice(0);
        const wait = gate;
        gate = null;
        await wait;
        written.push(...taken);
      },
      hasPending: () => pending.length > 0,
      intervalMs: 1000,
    });

    void loop.flushNow();
    pending.push("late");
    const drained = loop.drain();
    release();
    await drained;
    expect(written).toEqual(["first", "late"]);
  });
});
