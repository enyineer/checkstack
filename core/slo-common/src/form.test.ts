import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { sloContract } from "./rpc-contract";
import {
  sloObjectiveForm,
  sloObjectiveSummary,
  SLO_SUMMARY_TEMPLATE,
  UpdateSloObjectiveInputSchema,
} from "./form";

function inputSchemaFor(procName: keyof typeof sloContract): ZodType {
  const proc = sloContract[procName] as unknown as Record<string, unknown>;
  const orpc = proc["~orpc"] as { inputSchema?: ZodType };
  if (!orpc.inputSchema) throw new Error(`${String(procName)} has no input`);
  return orpc.inputSchema;
}

type JsonNode = Record<string, unknown> & { properties?: Record<string, JsonNode> };

const json = sloObjectiveForm.toJsonSchema() as JsonNode;
const property = (key: string): JsonNode => json.properties?.[key] ?? {};

describe("sloObjectiveForm", () => {
  test("describes every field for the form, the AI and GitOps", () => {
    expect(property("systemId")["x-resource"]).toEqual({ type: "catalog.system", action: "manage" });
    expect(property("healthCheckConfigurationId")["x-resource"]).toEqual({
      type: "healthcheck.healthcheck",
      action: "read",
      // Only the checks assigned to the picked system are offered.
      within: "systemId",
    });
    expect(property("excludedDependencyIds")["x-resource"]).toEqual({
      type: "catalog.system",
      action: "read",
      multiple: true,
    });
    expect(property("target")["x-unit"]).toBe("%");
    expect(property("windowDays")["x-duration"]).toMatchObject({ storedAs: "d", min: "1d", max: "3650d" });
    expect(Object.keys(property("dependencyExclusion")["x-enum-labels"] as object)).toEqual([
      "strict",
      "self-only",
    ]);
    // Burn-rate thresholds sit under "More options".
    expect(property("burnRateThresholds")["x-advanced"]).toBe(true);
    expect(json["x-sections"]).toEqual([
      { id: "scope", title: "What to measure" },
      { id: "objective", title: "Target" },
      { id: "budget", title: "Allowed downtime" },
    ]);
  });

  test("summarizes the objective in one sentence (shared with the AI confirm card)", () => {
    expect(sloObjectiveSummary({ target: 99.9, windowDays: 30 })).toBe(
      "99.9% of checks healthy over 30 days",
    );
    expect(sloObjectiveForm.summary?.(sloObjectiveForm.schema.parse({ systemId: "s", target: 99.5, windowDays: 7 }))).toBe(
      "99.5% of checks healthy over 7 days",
    );
    expect(SLO_SUMMARY_TEMPLATE).toContain("{input.target}");
  });

  test("keeps the stored shape: window in whole days, defaults applied on create", () => {
    expect(sloObjectiveForm.schema.parse({ systemId: "sys", target: 99.9, windowDays: 30 })).toEqual({
      systemId: "sys",
      target: 99.9,
      windowDays: 30,
      dependencyExclusion: "strict",
      excludedDependencyIds: [],
      excludeMaintenanceWindows: false,
      burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 5 },
    });
  });
});

describe("createObjective dry run validates the whole draft", () => {
  const create = inputSchemaFor("createObjective");

  test("accepts a valid draft", () => {
    expect(create.safeParse({ systemId: "sys-1", target: 99.9, windowDays: 30 }).success).toBe(true);
  });

  test("reports every invalid field at once, each with its path", () => {
    const result = create.safeParse({
      target: 120,
      windowDays: 1.5,
      dependencyExclusion: "loose",
      burnRateThresholds: { warningPercent: -1 },
    });
    expect(result.success).toBe(false);
    const paths = (result.error?.issues ?? []).map((issue) => issue.path.join("."));
    expect(paths).toEqual(
      expect.arrayContaining([
        "systemId",
        "target",
        "windowDays",
        "dependencyExclusion",
        "burnRateThresholds.warningPercent",
      ]),
    );
  });

  test("rejects a window beyond the 10 year bound with a readable message", () => {
    const result = create.safeParse({ systemId: "sys-1", target: 99, windowDays: 4000 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Enter a time from 1 day to 3650 days.");
  });
});

describe("updateObjective dry run", () => {
  const update = inputSchemaFor("updateObjective");

  test("omitted fields keep their value: no form defaults on update", () => {
    expect(UpdateSloObjectiveInputSchema.parse({ id: "slo-1", target: 99 })).toEqual({
      id: "slo-1",
      target: 99,
    });
  });

  test("the scope cannot change after create", () => {
    expect(Object.keys(UpdateSloObjectiveInputSchema.shape)).not.toContain("systemId");
    expect(Object.keys(UpdateSloObjectiveInputSchema.shape)).not.toContain(
      "healthCheckConfigurationId",
    );
  });

  test("rejects an invalid change with its path", () => {
    const result = update.safeParse({ id: "slo-1", windowDays: 0, dependencyExclusion: "x" });
    expect(result.success).toBe(false);
    expect((result.error?.issues ?? []).map((issue) => issue.path.join("."))).toEqual(
      expect.arrayContaining(["windowDays", "dependencyExclusion"]),
    );
  });
});
