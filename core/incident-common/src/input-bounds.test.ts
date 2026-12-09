import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { incidentContract } from "./rpc-contract";
import { CreateIncidentInputSchema } from "./schemas";

function inputSchemaFor(procName: keyof typeof incidentContract): ZodType {
  const proc = incidentContract[procName] as unknown as Record<string, unknown>;
  const orpc = proc["~orpc"] as { inputSchema?: ZodType };
  if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
  return orpc.inputSchema;
}

describe("incident inputs are bounded", () => {
  test("listIncidents defaults limit to 500 and caps it", () => {
    const schema = inputSchemaFor("listIncidents");
    expect((schema.parse({}) as { limit: number }).limit).toBe(500);
    expect(schema.safeParse({ limit: 500 }).success).toBe(true);
    expect(schema.safeParse({ limit: 501 }).success).toBe(false);
  });

  test("the removed service-only auto-incident procedures are gone", () => {
    expect("createAutoIncident" in incidentContract).toBe(false);
    expect("resolveAutoIncident" in incidentContract).toBe(false);
  });

  test("create bounds title, description, message and system list", () => {
    const base = {
      title: "Database down",
      severity: "major" as const,
      systemIds: ["s1"],
    };
    expect(CreateIncidentInputSchema.safeParse(base).success).toBe(true);
    expect(
      CreateIncidentInputSchema.safeParse({ ...base, title: "x".repeat(201) })
        .success,
    ).toBe(false);
    expect(
      CreateIncidentInputSchema.safeParse({
        ...base,
        description: "x".repeat(10_001),
      }).success,
    ).toBe(false);
    expect(
      CreateIncidentInputSchema.safeParse({
        ...base,
        systemIds: Array.from({ length: 201 }, (_, i) => `s${i}`),
      }).success,
    ).toBe(false);
  });

  test("bulk actions cap the id list at 200", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `i${i}`);
    const schema = inputSchemaFor("bulkDeleteIncidents");
    expect(schema.safeParse({ ids: ids(200) }).success).toBe(true);
    expect(schema.safeParse({ ids: ids(201) }).success).toBe(false);
  });
});
