import { describe, expect, expectTypeOf, it } from "bun:test";
import { z } from "zod";
import {
  ANOMALY_SENSITIVITY_MULTIPLIERS,
  toJsonSchema,
  type AnomalySensitivityMultiplier,
} from "@checkstack/common";
import {
  ANOMALY_SENSITIVITY_LEVELS,
  ANOMALY_SENSITIVITY_MULTIPLIER,
  sensitivityFromMultiplier,
  sensitivityLevelOf,
  sensitivityMultiplier,
  type AnomalySensitivity,
} from "./sensitivity";
import {
  AnomalyFieldConfigSchema,
  AnomalySettingsSchema,
  PartialAnomalySettingsSchema,
  anomalyFieldConfigForm,
  type AnomalyFieldConfig,
  type AnomalyFieldConfigInput,
} from "./schema";

describe("sensitivity scale", () => {
  it("maps every level to one multiplier of the shared scale, in order", () => {
    expect(ANOMALY_SENSITIVITY_LEVELS.map((level) => sensitivityMultiplier(level))).toEqual([
      ...ANOMALY_SENSITIVITY_MULTIPLIERS,
    ]);
  });

  it("reads every plugin default multiplier as its exact level", () => {
    for (const multiplier of ANOMALY_SENSITIVITY_MULTIPLIERS) {
      expect(ANOMALY_SENSITIVITY_MULTIPLIER[sensitivityLevelOf(multiplier)]).toBe(multiplier);
    }
  });

  it("snaps legacy slider values to the nearest level", () => {
    const cases: [number, AnomalySensitivity][] = [
      [0, "very-high"],
      [-1, "very-high"],
      [0.5, "very-high"],
      [0.6, "high"],
      [0.7, "high"],
      [0.8, "high"],
      [0.9, "normal"],
      [1, "normal"],
      [1.2, "normal"],
      [1.3, "reduced"],
      [1.5, "reduced"],
      [1.7, "reduced"],
      [1.8, "low"],
      [2, "low"],
      [2.2, "low"],
      [2.3, "very-low"],
      [2.5, "very-low"],
      [2.7, "very-low"],
      [2.8, "minimal"],
      [3, "minimal"],
      [10, "minimal"],
    ];
    for (const [multiplier, level] of cases) {
      expect(sensitivityFromMultiplier(multiplier)).toBe(level);
    }
  });
});

describe("AnomalyFieldConfigSchema", () => {
  it("accepts a level and converts a legacy number to its level", () => {
    expect(AnomalyFieldConfigSchema.parse({ sensitivity: "low" }).sensitivity).toBe("low");
    expect(AnomalyFieldConfigSchema.parse({ sensitivity: 2 }).sensitivity).toBe("low");
    expect(AnomalyFieldConfigSchema.parse({ sensitivity: 0.8 }).sensitivity).toBe("high");
    expect(PartialAnomalySettingsSchema.parse({ sensitivity: 3 }).sensitivity).toBe("minimal");
    expect(
      AnomalySettingsSchema.parse({ fieldOverrides: { latencyMs: { sensitivity: 1.5 } } })
        .fieldOverrides?.latencyMs?.sensitivity,
    ).toBe("reduced");
  });

  it("rejects an unknown level", () => {
    expect(AnomalyFieldConfigSchema.safeParse({ sensitivity: "extreme" }).success).toBe(false);
  });

  it("types the stored value as a level and the input as a level or legacy number", () => {
    expectTypeOf<AnomalyFieldConfig["sensitivity"]>().toEqualTypeOf<AnomalySensitivity | undefined>();
    expectTypeOf<AnomalyFieldConfigInput["sensitivity"]>().toEqualTypeOf<
      AnomalySensitivity | number | undefined
    >();
    // @ts-expect-error - a stored field override carries a level, not a multiplier
    const wrong: AnomalyFieldConfig = { sensitivity: 2 };
    void wrong;
    // @ts-expect-error - plugin defaults are steps of the scale, not any number
    const notAStep: AnomalySensitivityMultiplier = 1.2;
    void notAStep;
  });

  it("serves the level as a labelled enum to forms and agents", () => {
    const json = toJsonSchema(AnomalyFieldConfigSchema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    const sensitivity = json.properties.sensitivity;
    expect(sensitivity.enum).toEqual([...ANOMALY_SENSITIVITY_LEVELS]);
    expect(sensitivity.title).toBe("Sensitivity");
    expect(Object.keys(sensitivity["x-enum-labels"] as object)).toEqual([
      ...ANOMALY_SENSITIVITY_LEVELS,
    ]);
    expect(json.properties.direction["x-enum-labels"]).toBeDefined();
    expect(json.properties.minRelativeDelta["x-field-kind"]).toBe("anomaly.relative-change");
    const input = z.toJSONSchema(AnomalyFieldConfigSchema, { io: "input" }) as {
      properties: Record<string, { enum?: unknown[] }>;
    };
    expect(input.properties.sensitivity.enum).toEqual([...ANOMALY_SENSITIVITY_LEVELS]);
  });

  it("labels every field and declares its sections", () => {
    const json = anomalyFieldConfigForm.toJsonSchema() as {
      properties: Record<string, { title?: string; "x-section"?: string }>;
    };
    for (const [key, property] of Object.entries(json.properties)) {
      expect({ key, title: typeof property.title }).toEqual({ key, title: "string" });
    }
  });
});
