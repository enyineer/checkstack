import { describe, expect, test } from "bun:test";
import path from "node:path";

const E2E = path.resolve(import.meta.dir, "../core/e2e");

/** The spec tests one CI leg runs, as "project > file:line" lines. */
function listed({ part, args = [] }: { part?: string; args?: string[] }): string[] {
  const run = Bun.spawnSync(["bunx", "playwright", "test", "--list", ...args], {
    cwd: E2E,
    env: { ...process.env, CHECKSTACK_E2E_PART: part ?? "" },
  });
  const out = run.stdout.toString();
  if (run.exitCode !== 0) throw new Error(out + run.stderr.toString());
  return out
    .split("\n")
    .map((line) => /^\s+\[([\w-]+)\] › (\S+?:\d+:\d+)/.exec(line))
    .filter((match) => match !== null)
    .map((match) => `${match[1]} > ${match[2]}`);
}

describe("the CI legs of the e2e suite", () => {
  test(
    "split the parallel specs, and together run every test",
    () => {
      const all = listed({});
      const shards = [1, 2, 3, 4].map((i) =>
        listed({ part: "parallel", args: [`--shard=${i}/4`] }),
      );
      const specs = shards.map(
        (shard) => shard.filter((line) => line.startsWith("chromium >")).length,
      );
      const total = specs.reduce((sum, count) => sum + count, 0);
      // An even split would be a quarter each; one leg with everything is the bug.
      for (const count of specs) {
        expect(count).toBeGreaterThan(0);
        expect(count).toBeLessThan(total / 2);
      }
      const legs = new Set([...shards.flat(), ...listed({ part: "global-state" })]);
      expect(all.filter((line) => !legs.has(line))).toEqual([]);
    },
    120_000,
  );
});
