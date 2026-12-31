import { describe, expect, it } from "bun:test";
import { runUpgradeStep } from "./upgrade-step";

function harness() {
  const lines: string[] = [];
  const log = (level: string) => (message: string) => void lines.push(`${level} ${message}`);
  return { lines, logger: { info: log("info"), warn: log("warn"), error: log("error") } };
}

describe("runUpgradeStep", () => {
  it("does not hold up the start, and finishes the work once the database is back", async () => {
    const { lines, logger } = harness();
    const attempts: boolean[] = [];
    const finished = Promise.withResolvers<void>();
    await runUpgradeStep({
      name: "Moving secrets",
      logger,
      delaysMs: [1, 1, 1],
      run: async ({ isRetry }) => {
        attempts.push(isRetry);
        if (attempts.length < 3) throw new Error("connection timeout");
        finished.resolve();
      },
    });
    expect(attempts).toEqual([false]);
    await finished.promise;
    await Bun.sleep(5);
    expect(attempts).toEqual([false, true, true]);
    expect(lines.at(-1)).toBe("info Moving secrets: done after 3 attempts");
  });

  it("gives up loudly", async () => {
    const { lines, logger } = harness();
    let attempts = 0;
    await runUpgradeStep({
      name: "Moving secrets",
      logger,
      delaysMs: [1],
      run: async () => {
        attempts += 1;
        throw new Error("no such table");
      },
    });
    await Bun.sleep(20);
    expect(attempts).toBe(2);
    expect(lines.at(-1)).toContain("error Moving secrets: gave up after 2 attempts");
  });
});
