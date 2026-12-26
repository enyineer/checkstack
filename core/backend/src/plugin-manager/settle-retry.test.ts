import { describe, expect, it } from "bun:test";
import { withSettleRetry } from "./plugin-phases";

describe("withSettleRetry", () => {
  /** A migration pass: settle, then migrate, like `runPluginMigrations`. */
  function pass({ settleFailures = 0, migrateFails = false }: { settleFailures?: number; migrateFails?: boolean }) {
    const calls: string[] = [];
    let left = settleFailures;
    const run = withSettleRetry({
      pluginId: "acme",
      delaysMs: [0, 0],
      run: async ({ guard }) => {
        await guard(async () => {
          calls.push("settle");
          if (left > 0) {
            left -= 1;
            throw new Error("connection timeout");
          }
        });
        calls.push("migrate");
        if (migrateFails) throw new Error("syntax error");
        return "migrated";
      },
    });
    return { run, calls };
  }

  it("migrates only after settling succeeded", async () => {
    const { run, calls } = pass({ settleFailures: 2 });
    expect(await run).toBe("migrated");
    expect(calls).toEqual(["settle", "settle", "settle", "migrate"]);
  });

  it("never migrates when settling keeps failing", async () => {
    const { run, calls } = pass({ settleFailures: 9 });
    await expect(run).rejects.toThrow("connection timeout");
    expect(calls).toEqual(["settle", "settle", "settle"]);
  });

  it("does not repeat a failed migration", async () => {
    const { run, calls } = pass({ migrateFails: true });
    await expect(run).rejects.toThrow("syntax error");
    expect(calls).toEqual(["settle", "migrate"]);
  });
});
