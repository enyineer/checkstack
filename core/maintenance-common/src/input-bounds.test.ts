import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { maintenanceContract } from "./rpc-contract";
import { CreateMaintenanceInputSchema } from "./schemas";

function inputSchemaFor(procName: keyof typeof maintenanceContract): ZodType {
  const proc = maintenanceContract[procName] as unknown as Record<
    string,
    unknown
  >;
  const orpc = proc["~orpc"] as { inputSchema?: ZodType };
  if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
  return orpc.inputSchema;
}

describe("maintenance inputs are bounded", () => {
  test("listMaintenances defaults limit to 500 and caps it", () => {
    const schema = inputSchemaFor("listMaintenances");
    expect((schema.parse({}) as { limit: number }).limit).toBe(500);
    expect(schema.safeParse({ limit: 501 }).success).toBe(false);
  });

  test("create bounds title, description and system list", () => {
    const base = {
      title: "Planned upgrade",
      startAt: new Date("2026-01-01T00:00:00Z"),
      endAt: new Date("2026-01-01T02:00:00Z"),
      systemIds: ["s1"],
    };
    expect(CreateMaintenanceInputSchema.safeParse(base).success).toBe(true);
    expect(
      CreateMaintenanceInputSchema.safeParse({
        ...base,
        title: "x".repeat(201),
      }).success,
    ).toBe(false);
    expect(
      CreateMaintenanceInputSchema.safeParse({
        ...base,
        description: "x".repeat(10_001),
      }).success,
    ).toBe(false);
    expect(
      CreateMaintenanceInputSchema.safeParse({
        ...base,
        systemIds: Array.from({ length: 201 }, (_, i) => `s${i}`),
      }).success,
    ).toBe(false);
  });
});
