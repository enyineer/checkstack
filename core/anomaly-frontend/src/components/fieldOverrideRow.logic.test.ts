import { describe, expect, it } from "bun:test";
import {
  AnomalySettingsSchema,
  PartialAnomalySettingsSchema,
  anomalyFieldConfigForm,
  resolveEffectiveConfig,
  sensitivityMultiplier,
  type AnomalyFieldConfig,
  type AnomalySettings,
} from "@checkstack/anomaly-common";
import {
  effectiveFieldConfig,
  fieldDefaults,
  fieldSummary,
  isFieldOverridden,
  nextFieldOverride,
  rowFormSchema,
  withTemplateDefaults,
  type AnomalyFieldMeta,
} from "./fieldOverrideRow.logic";
import { checkAnomalySettings } from "./settingsValidation.logic";
import { fractionToPercent, percentToFraction } from "./relativeChange.logic";

const latency: AnomalyFieldMeta = {
  path: "responseTimeMs",
  label: "Response time",
  type: "number",
  unit: "ms",
  defaultEnabled: true,
  defaultDirection: "lower-is-better",
  defaultSensitivity: "low",
  defaultMinAbsoluteDelta: 50,
};
const status: AnomalyFieldMeta = { path: "status", label: "Status", type: "string", defaultEnabled: true };

const base = anomalyFieldConfigForm.toJsonSchema() as {
  properties: Record<string, Record<string, unknown>>;
};

describe("field override rows", () => {
  it("shows the collector and engine defaults when nothing is overridden", () => {
    expect(fieldDefaults(latency)).toEqual({
      enabled: true,
      sensitivity: "low",
      direction: "lower-is-better",
      confirmationWindow: 3,
      minAbsoluteDelta: 50,
      minRelativeDelta: 0,
      driftEnabled: true,
      driftThreshold: 2,
    });
    expect(fieldDefaults(status).sensitivity).toBe("normal");
    expect(fieldDefaults(status).direction).toBeUndefined();
  });

  it("writes only the key a person changed, never the untouched defaults", () => {
    const previous = effectiveFieldConfig({ meta: latency, override: undefined });
    expect(
      nextFieldOverride({ override: undefined, previous, next: { ...previous, sensitivity: "high" } }),
    ).toEqual({ sensitivity: "high" });
    // Opening a row and "changing" nothing stores nothing.
    expect(nextFieldOverride({ override: undefined, previous, next: { ...previous } })).toBeUndefined();
  });

  it("keeps an existing override following the row and drops a cleared key", () => {
    const override = { sensitivity: "high" as const, direction: "deviation" as const };
    const previous = effectiveFieldConfig({ meta: latency, override });
    expect(previous.sensitivity).toBe("high");
    expect(
      nextFieldOverride({
        override,
        previous,
        next: { ...previous, sensitivity: "low", direction: undefined },
      }),
    ).toEqual({ sensitivity: "low" });
  });

  it("reports whether a row carries an override", () => {
    expect(isFieldOverridden(undefined)).toBe(false);
    expect(isFieldOverridden({})).toBe(false);
    expect(isFieldOverridden({ enabled: false })).toBe(true);
  });

  it("derives the row form from the served per-field form", () => {
    const numeric = rowFormSchema({ base, meta: latency, value: fieldDefaults(latency) });
    expect(Object.keys(numeric.properties ?? {})).toEqual(Object.keys(base.properties));
    expect(numeric.properties?.minAbsoluteDelta["x-unit"]).toBe("ms");
    expect(numeric.properties?.sensitivity.enum).toEqual(base.properties.sensitivity.enum);

    const categorical = rowFormSchema({ base, meta: status, value: fieldDefaults(status) });
    expect(Object.keys(categorical.properties ?? {})).toEqual([
      "enabled",
      "sensitivity",
      "direction",
      "confirmationWindow",
    ]);

    const off = rowFormSchema({ base, meta: latency, value: { ...fieldDefaults(latency), enabled: false } });
    expect(Object.keys(off.properties ?? {})).toEqual(["enabled"]);
  });

  it("starts a per-system row from the template's override of the field", () => {
    const [row] = withTemplateDefaults({
      fields: [latency],
      templateOverrides: { responseTimeMs: { sensitivity: "minimal", minRelativeDelta: 0.25 } },
    });
    expect(row.defaultSensitivity).toBe("minimal");
    expect(row.defaultMinRelativeDelta).toBe(0.25);
    expect(row.defaultMinAbsoluteDelta).toBe(50);
    expect(withTemplateDefaults({ fields: [status], templateOverrides: undefined })).toEqual([status]);
  });

  it("shows a system's row exactly as the engine evaluates it", () => {
    const template: AnomalyFieldConfig = {
      enabled: true,
      direction: "deviation",
      sensitivity: "minimal",
      confirmationWindow: 6,
      minAbsoluteDelta: 200,
    };
    const settings: AnomalySettings = {
      enabled: true,
      baselineWindow: "7d",
      notify: true,
      fieldOverrides: { [latency.path]: template },
    };
    const [meta] = withTemplateDefaults({
      fields: [latency],
      templateOverrides: settings.fieldOverrides,
    });
    const previous = effectiveFieldConfig({ meta, override: undefined });
    // The person changes one key; only that key is stored.
    const override = nextFieldOverride({
      override: undefined,
      previous,
      next: { ...previous, minRelativeDelta: 0.5 },
    });
    expect(override).toEqual({ minRelativeDelta: 0.5 });

    const shown = effectiveFieldConfig({ meta, override });
    const evaluated = resolveEffectiveConfig(
      latency.path,
      settings,
      { fieldOverrides: { [latency.path]: override ?? {} } },
      { sensitivity: sensitivityMultiplier("low"), minAbsoluteDelta: 50 },
    );
    expect(evaluated).toEqual({
      ...evaluated,
      ...shown,
      sensitivity: sensitivityMultiplier(shown.sensitivity ?? "normal"),
    });
    expect(evaluated.confirmationWindow).toBe(6);
  });

  it("summarizes the effective settings in plain language", () => {
    expect(fieldSummary({ meta: latency, value: fieldDefaults(latency) })).toBe(
      "Alerts when the value rises above what is usual (lower is better), for 3 runs in a row and the change is at least 50 ms. Sensitivity: low.",
    );
    expect(fieldSummary({ meta: status, value: { ...fieldDefaults(status), confirmationWindow: 1 } })).toBe(
      "Alerts when the value is not the one it nearly always is, for 1 run.",
    );
    expect(fieldSummary({ meta: status, value: { enabled: false } })).toBe(
      "Anomaly detection is off for this value.",
    );
  });
});

describe("checkAnomalySettings", () => {
  it("passes valid settings through the server schema", () => {
    const result = checkAnomalySettings({
      schema: AnomalySettingsSchema,
      values: {
        enabled: true,
        baselineWindow: "7d",
        notify: true,
        fieldOverrides: { responseTimeMs: { sensitivity: "high" } },
      },
    });
    expect(result).toEqual({
      ok: true,
      value: {
        enabled: true,
        baselineWindow: "7d",
        notify: true,
        fieldOverrides: { responseTimeMs: { sensitivity: "high" } },
      },
    });
  });

  it("puts a field problem on its row and names the row in the panel error", () => {
    const result = checkAnomalySettings({
      schema: PartialAnomalySettingsSchema,
      values: {
        fieldOverrides: {
          responseTimeMs: { confirmationWindow: 1.5, minAbsoluteDelta: -1 },
        },
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.fieldErrors.responseTimeMs).toSorted()).toEqual([
      "confirmationWindow",
      "minAbsoluteDelta",
    ]);
    expect(result.formError).toContain("responseTimeMs");
  });

  it("reports a problem outside the rows on the panel", () => {
    const result = checkAnomalySettings({
      schema: PartialAnomalySettingsSchema,
      values: { baselineWindow: "x".repeat(40) },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fieldErrors).toEqual({});
    expect(result.formError).toContain("baselineWindow");
  });
});

describe("relative change percentages", () => {
  it("edits a stored fraction as a percentage without float noise", () => {
    expect(fractionToPercent(0.07)).toBe(7);
    expect(percentToFraction(7)).toBe(0.07);
    expect(percentToFraction(150)).toBe(1.5);
    expect(percentToFraction(-5)).toBe(0);
  });
});
