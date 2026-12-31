import { describe, expect, test } from "bun:test";
import { createConvergeLoop } from "./converge-loop";

describe("createConvergeLoop", () => {
  test("a failed pass is logged and tried again until it works", async () => {
    let calls = 0;
    const warnings: string[] = [];
    const done = Promise.withResolvers<void>();
    const loop = createConvergeLoop({
      converge: async () => {
        if (++calls < 3) throw new Error("storage is away");
        done.resolve();
      },
      logger: { warn: (message) => warnings.push(message) },
      retryMs: 1,
    });
    await loop.run();
    await done.promise;
    loop.stop();
    expect(calls).toBe(3);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("storage is away");
  });

  test("runs at regular intervals, so a missed change is picked up", async () => {
    let calls = 0;
    const done = Promise.withResolvers<void>();
    const loop = createConvergeLoop({
      converge: async () => {
        if (++calls === 2) done.resolve();
      },
      intervalMs: 1,
    });
    loop.start();
    await done.promise;
    loop.stop();
    const stoppedAt = calls;
    await Bun.sleep(20);
    expect(calls).toBeLessThanOrEqual(stoppedAt + 1);
  });
});
