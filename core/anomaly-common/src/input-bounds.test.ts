import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { anomalyContract, ListAnomaliesPageInputSchema } from "./rpc-contract";

describe("anomaly list inputs are bounded", () => {
  test("getAnomalies has a default and a maximum limit", () => {
    const proc = anomalyContract.getAnomalies as unknown as Record<
      string,
      unknown
    >;
    const schema = (proc["~orpc"] as { inputSchema: ZodType }).inputSchema;
    expect((schema.parse({}) as { limit: number }).limit).toBe(50);
    expect(schema.safeParse({ limit: 500 }).success).toBe(true);
    expect(schema.safeParse({ limit: 501 }).success).toBe(false);
    expect(schema.safeParse({ limit: 1.5 }).success).toBe(false);
  });

  test("listAnomaliesPage uses startDate / endDate and bounds its arrays", () => {
    const parsed = ListAnomaliesPageInputSchema.parse({
      startDate: "2026-01-01T00:00:00Z",
      endDate: "2026-01-02T00:00:00Z",
    });
    expect(parsed.startDate).toBeInstanceOf(Date);
    expect(parsed.endDate).toBeInstanceOf(Date);
    expect(parsed.limit).toBe(50);
    expect(
      ListAnomaliesPageInputSchema.safeParse({
        states: Array.from({ length: 11 }, () => "anomaly"),
      }).success,
    ).toBe(false);
    expect(
      ListAnomaliesPageInputSchema.safeParse({ cursor: "x".repeat(501) })
        .success,
    ).toBe(false);
  });
});
