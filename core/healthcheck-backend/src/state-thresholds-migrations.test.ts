import { describe, expect, test } from "bun:test";
import { stateThresholds } from "./state-thresholds-migrations";

describe("stored state thresholds v1 -> v2", () => {
  test("drops the dead consecutive healthy block", async () => {
    const parsed = await stateThresholds.parse({
      version: 1,
      data: {
        mode: "consecutive",
        healthy: { minSuccessCount: 3 },
        degraded: { minFailureCount: 2 },
        unhealthy: { minFailureCount: 5 },
      },
    });
    expect(parsed).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 2 },
      unhealthy: { minFailureCount: 5 },
    });
  });

  test("keeps window thresholds unchanged", async () => {
    const data = {
      mode: "window" as const,
      windowSize: 10,
      degraded: { minFailureCount: 3 },
      unhealthy: { minFailureCount: 7 },
    };
    expect(await stateThresholds.parse({ version: 1, data })).toEqual(data);
  });

  test("reads version 2 rows written by migration 0025", async () => {
    const parsed = await stateThresholds.parse({
      version: 2,
      data: { mode: "consecutive", degraded: { minFailureCount: 4 }, unhealthy: { minFailureCount: 6 } },
    });
    expect(parsed).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 4 },
      unhealthy: { minFailureCount: 6 },
    });
  });

  test("every declared v1 example migrates to the current schema", async () => {
    for (const example of stateThresholds.migrationExamples) {
      const result = await stateThresholds.safeParse({ version: 1, data: example });
      expect(result.success).toBe(true);
    }
  });
});
