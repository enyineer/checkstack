import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { sloContract } from "./rpc-contract";
import { CreateSloObjectiveInputSchema } from "./schemas";

function inputSchemaFor(procName: keyof typeof sloContract): ZodType {
  const proc = sloContract[procName] as unknown as Record<string, unknown>;
  const orpc = proc["~orpc"] as { inputSchema?: ZodType };
  if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
  return orpc.inputSchema;
}

describe("slo list inputs are bounded", () => {
  test("getDowntimeEvents caps limit", () => {
    const schema = inputSchemaFor("getDowntimeEvents");
    const parsed = schema.parse({ objectiveId: "o" }) as { limit: number };
    expect(parsed.limit).toBe(50);
    expect(schema.safeParse({ objectiveId: "o", limit: 500 }).success).toBe(
      true,
    );
    expect(schema.safeParse({ objectiveId: "o", limit: 501 }).success).toBe(
      false,
    );
    expect(schema.safeParse({ objectiveId: "o", limit: 0 }).success).toBe(
      false,
    );
  });

  test("getRecentMilestones caps limit", () => {
    const schema = inputSchemaFor("getRecentMilestones");
    expect((schema.parse({}) as { limit: number }).limit).toBe(20);
    expect(schema.safeParse({ limit: 100 }).success).toBe(true);
    expect(schema.safeParse({ limit: 101 }).success).toBe(false);
  });

  test("getBulkObjectivesForSystems caps the system id list", () => {
    const schema = inputSchemaFor("getBulkObjectivesForSystems");
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
    expect(schema.safeParse({ systemIds: ids(1000) }).success).toBe(true);
    expect(schema.safeParse({ systemIds: ids(1001) }).success).toBe(false);
  });

  test("getDailySnapshots rejects a range longer than the maximum window", () => {
    const schema = inputSchemaFor("getDailySnapshots");
    const startDate = new Date("2020-01-01T00:00:00Z");
    expect(
      schema.safeParse({
        objectiveId: "o",
        startDate,
        endDate: new Date("2021-01-01T00:00:00Z"),
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        objectiveId: "o",
        startDate,
        endDate: new Date("2031-01-01T00:00:00Z"),
      }).success,
    ).toBe(false);
  });
});

describe("slo create input", () => {
  test("bounds excludedDependencyIds", () => {
    const base = { systemId: "s", target: 99.9, windowDays: 30 };
    expect(CreateSloObjectiveInputSchema.safeParse(base).success).toBe(true);
    expect(
      CreateSloObjectiveInputSchema.safeParse({
        ...base,
        excludedDependencyIds: Array.from({ length: 201 }, (_, i) => `d${i}`),
      }).success,
    ).toBe(false);
  });
});
