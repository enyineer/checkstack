import {
  ANOMALY_ENGINE_DEFAULTS,
  ANOMALY_SENSITIVITY_LABELS,
  ANOMALY_DIRECTION_LABELS,
  sensitivityLevelOf,
  type AnomalyDirection,
  type AnomalyFieldConfig,
  type AnomalySensitivity,
} from "@checkstack/anomaly-common";

/**
 * One result field the anomaly editor offers, with the defaults a row starts
 * from: the template's override (on an assignment), else the collector's
 * declared default, else nothing (the engine default applies).
 */
export interface AnomalyFieldMeta {
  /** The stored field path (`collectors.<item id>.<field>`), shown secondary. */
  path: string;
  /** What a person calls the field ("Status code"). */
  label: string;
  /** The check item it belongs to ("HTTP request"), when it belongs to one. */
  source?: string;
  type: string;
  unit?: string;
  defaultEnabled: boolean;
  defaultDirection?: AnomalyDirection;
  defaultSensitivity?: AnomalySensitivity;
  defaultConfirmationWindow?: number;
  defaultDriftEnabled?: boolean;
  defaultDriftThreshold?: number;
  defaultMinAbsoluteDelta?: number;
  defaultMinRelativeDelta?: number;
}

/** Every key a row edits, in a fixed order. */
export const FIELD_CONFIG_KEYS = [
  "enabled",
  "sensitivity",
  "direction",
  "confirmationWindow",
  "minAbsoluteDelta",
  "minRelativeDelta",
  "driftEnabled",
  "driftThreshold",
] as const satisfies readonly (keyof AnomalyFieldConfig)[];

/** The engine's sensitivity as a level. */
const ENGINE_SENSITIVITY = sensitivityLevelOf(ANOMALY_ENGINE_DEFAULTS.sensitivity);

/** What a row shows when the field has no override: its inherited defaults. */
export function fieldDefaults(meta: AnomalyFieldMeta): AnomalyFieldConfig {
  return {
    enabled: meta.defaultEnabled,
    sensitivity: meta.defaultSensitivity ?? ENGINE_SENSITIVITY,
    ...(meta.defaultDirection === undefined ? {} : { direction: meta.defaultDirection }),
    confirmationWindow: meta.defaultConfirmationWindow ?? ANOMALY_ENGINE_DEFAULTS.confirmationWindow,
    minAbsoluteDelta: meta.defaultMinAbsoluteDelta ?? ANOMALY_ENGINE_DEFAULTS.minAbsoluteDelta,
    minRelativeDelta: meta.defaultMinRelativeDelta ?? ANOMALY_ENGINE_DEFAULTS.minRelativeDelta,
    driftEnabled: meta.defaultDriftEnabled ?? ANOMALY_ENGINE_DEFAULTS.driftEnabled,
    driftThreshold: meta.defaultDriftThreshold ?? ANOMALY_ENGINE_DEFAULTS.driftThreshold,
  };
}

/**
 * A per-system row's defaults: the check's template override of the field
 * where it sets a key, else the collector default.
 */
export function withTemplateDefaults({
  fields,
  templateOverrides,
}: {
  fields: readonly AnomalyFieldMeta[];
  templateOverrides: Readonly<Record<string, AnomalyFieldConfig>> | undefined;
}): AnomalyFieldMeta[] {
  return fields.map((meta) => {
    const template = templateOverrides?.[meta.path];
    if (!template) return meta;
    return {
      ...meta,
      defaultEnabled: template.enabled ?? meta.defaultEnabled,
      defaultSensitivity: template.sensitivity ?? meta.defaultSensitivity,
      defaultConfirmationWindow: template.confirmationWindow ?? meta.defaultConfirmationWindow,
      defaultDirection: template.direction ?? meta.defaultDirection,
      defaultDriftEnabled: template.driftEnabled ?? meta.defaultDriftEnabled,
      defaultDriftThreshold: template.driftThreshold ?? meta.defaultDriftThreshold,
      defaultMinAbsoluteDelta: template.minAbsoluteDelta ?? meta.defaultMinAbsoluteDelta,
      defaultMinRelativeDelta: template.minRelativeDelta ?? meta.defaultMinRelativeDelta,
    };
  });
}

/** The values a row shows: its override over its defaults. */
export function effectiveFieldConfig({
  meta,
  override,
}: {
  meta: AnomalyFieldMeta;
  override: AnomalyFieldConfig | undefined;
}): AnomalyFieldConfig {
  const merged: AnomalyFieldConfig = { ...fieldDefaults(meta) };
  for (const key of FIELD_CONFIG_KEYS) {
    const value = override?.[key];
    if (value !== undefined) Object.assign(merged, { [key]: value });
  }
  return merged;
}

/**
 * The override after a row changed from `previous` (the shown values) to
 * `next`. A key the override already set keeps following the row; a key it
 * did not set is written only when the person changed it away from the
 * default, so opening a row never turns defaults into overrides. A cleared
 * key (`undefined`, e.g. Behavior "None") falls back to the default. Returns
 * `undefined` when nothing is overridden any more.
 */
export function nextFieldOverride({
  override,
  previous,
  next,
}: {
  override: AnomalyFieldConfig | undefined;
  previous: AnomalyFieldConfig;
  next: Record<string, unknown>;
}): AnomalyFieldConfig | undefined {
  const result: Record<string, unknown> = {};
  for (const key of FIELD_CONFIG_KEYS) {
    const value = next[key];
    if (value === undefined) continue;
    const wasSet = override?.[key] !== undefined;
    if (wasSet || value !== previous[key]) result[key] = value;
  }
  return Object.keys(result).length === 0 ? undefined : (result as AnomalyFieldConfig);
}

/** A field whose detection is categorical (a status flips) rather than numeric. */
export function isCategoricalField({
  meta,
  direction,
}: {
  meta: AnomalyFieldMeta;
  direction: AnomalyDirection | undefined;
}): boolean {
  if (direction === "dominance") return true;
  return direction === undefined && (meta.type === "string" || meta.type === "boolean");
}

/** Keys a numeric band and a trend make sense for; a categorical field has neither. */
const NUMERIC_ONLY_KEYS = new Set<string>([
  "minAbsoluteDelta",
  "minRelativeDelta",
  "driftEnabled",
  "driftThreshold",
]);


/**
 * The row's form, derived from the served per-field form: a switched-off
 * field shows only its switch, a categorical field drops the numeric floors
 * and drift, and the absolute floor carries the field's unit.
 */
export function rowFormSchema<P extends object, S extends { properties?: Record<string, P> }>({
  base,
  meta,
  value,
}: {
  base: S;
  meta: AnomalyFieldMeta;
  value: AnomalyFieldConfig;
}): S {
  const categorical = isCategoricalField({ meta, direction: value.direction });
  const properties: Record<string, P> = {};
  for (const [key, property] of Object.entries(base.properties ?? {})) {
    if (value.enabled === false && key !== "enabled") continue;
    if (categorical && NUMERIC_ONLY_KEYS.has(key)) continue;
    properties[key] =
      key === "minAbsoluteDelta" && meta.unit ? { ...property, "x-unit": meta.unit } : property;
  }
  return { ...base, properties };
}

/** Whether a row carries any override. */
export function isFieldOverridden(override: AnomalyFieldConfig | undefined): boolean {
  return FIELD_CONFIG_KEYS.some((key) => override?.[key] !== undefined);
}

function describeBehavior(direction: AnomalyDirection | undefined): string {
  switch (direction) {
    case "higher-is-better": {
      return "drops below";
    }
    case "lower-is-better": {
      return "rises above";
    }
    case "deviation": {
      return "moves away from";
    }
    case "dominance": {
      return "flips from";
    }
    default: {
      return "deviates from";
    }
  }
}

function pluralize({ word, count }: { word: string; count: number }): string {
  return count === 1 ? word : `${word}s`;
}

/** The plain-language line above a row's form. */
export function fieldSummary({
  meta,
  value,
}: {
  meta: AnomalyFieldMeta;
  value: AnomalyFieldConfig;
}): string {
  if (value.enabled === false) return "Anomaly detection is off for this field.";
  const window = value.confirmationWindow ?? ANOMALY_ENGINE_DEFAULTS.confirmationWindow;
  const checks = `${window} consecutive ${pluralize({ word: "check", count: window })}`;
  if (isCategoricalField({ meta, direction: value.direction })) {
    return `Alerts when the value flips from its dominant state for ${checks}.`;
  }
  const floors: string[] = [];
  if ((value.minAbsoluteDelta ?? 0) > 0) {
    floors.push(`at least ${value.minAbsoluteDelta}${meta.unit ? ` ${meta.unit}` : ""}`);
  }
  if ((value.minRelativeDelta ?? 0) > 0) {
    floors.push(`at least ${Math.round((value.minRelativeDelta ?? 0) * 100)}%`);
  }
  const floorClause = floors.length > 0 ? ` and the change is ${floors.join(" or ")}` : "";
  const sensitivity = value.sensitivity
    ? ` Sensitivity: ${ANOMALY_SENSITIVITY_LABELS[value.sensitivity].label.toLowerCase()}.`
    : "";
  const behavior = value.direction ? ` (${ANOMALY_DIRECTION_LABELS[value.direction].label.toLowerCase()})` : "";
  return `Alerts when the value ${describeBehavior(value.direction)} the recent baseline${behavior} for ${checks}${floorClause}.${sensitivity}`;
}
