import { describe, expect, it } from "bun:test";
import { createImpactEvaluationLock } from "./notifications";

describe("createImpactEvaluationLock", () => {
  it("takes one lock connection at a time, in order, also after a failure", async () => {
    let held = 0;
    let most = 0;
    const lock = createImpactEvaluationLock({
      advisoryLock: {
        withXactLock: async ({ fn }) => {
          held += 1;
          most = Math.max(most, held);
          try {
            return await fn();
          } finally {
            held -= 1;
          }
        },
      },
    });
    const done: number[] = [];
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map((n) =>
        lock.withXactLock({
          key: "k",
          fn: async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            if (n === 2) throw new Error("health read timed out");
            done.push(n);
          },
        }),
      ),
    );
    expect(most).toBe(1);
    expect(done).toEqual([1, 3, 4]);
    expect(results.map((result) => result.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled",
    ]);
  });
});
