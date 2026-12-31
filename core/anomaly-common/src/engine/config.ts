import type {
  AnomalyDirection,
  AnomalyFieldConfig,
  AnomalySettings,
  PartialAnomalySettings,
} from "../schema";
import { sharedFieldPath } from "../field-path";
import { sensitivityMultiplier } from "../sensitivity";

export interface EffectiveConfig {
  enabled: boolean;
  sensitivity: number;
  confirmationWindow: number;
  direction?: AnomalyDirection;
  driftEnabled: boolean;
  driftThreshold: number;
  /** Practical-significance floor on absolute deviation (default 0). */
  minAbsoluteDelta: number;
  /** Practical-significance floor on relative deviation (default 0). */
  minRelativeDelta: number;
}

/**
 * Per-field schema-declared anomaly defaults. These are the plugin author's
 * tuned defaults — the layer beneath user-supplied field overrides.
 */
export interface SchemaDefaults {
  sensitivity?: number;
  confirmationWindow?: number;
  driftEnabled?: boolean;
  driftThreshold?: number;
  minAbsoluteDelta?: number;
  minRelativeDelta?: number;
}

/** Engine fallback constants: used only when neither the user nor the schema set a value (the editor shows them as the defaults). */
export const ANOMALY_ENGINE_DEFAULTS = {
  enabled: true,
  sensitivity: 1,
  confirmationWindow: 3,
  driftEnabled: true,
  driftThreshold: 2,
  minAbsoluteDelta: 0,
  minRelativeDelta: 0,
} as const;

/**
 * The override that applies to one field, merged key by key from the least to
 * the most specific entry: the plain field name (what GitOps files use), the
 * field on every check item of its type (what the editor stores), the field on
 * exactly this item. `undefined` when nothing overrides the field.
 */
export function fieldOverrideFor({
  fieldOverrides,
  path,
}: {
  fieldOverrides: Readonly<Record<string, AnomalyFieldConfig>> | undefined;
  path: string;
}): AnomalyFieldConfig | undefined {
  if (!fieldOverrides) return undefined;
  const shared = sharedFieldPath({ fieldPath: path });
  const keys = new Set([shared.slice(shared.lastIndexOf(".") + 1), shared, path]);
  const entries = [...keys].flatMap((key) => fieldOverrides[key] ?? []);
  return entries.length === 0 ? undefined : mergeFieldConfigs(entries);
}

/** Later entries win, key by key; a key that is not set never hides one that is. */
function mergeFieldConfigs(
  entries: readonly (AnomalyFieldConfig | undefined)[],
): AnomalyFieldConfig {
  const merged: AnomalyFieldConfig = {};
  for (const entry of entries) {
    for (const [key, value] of Object.entries(entry ?? {})) {
      if (value !== undefined) Object.assign(merged, { [key]: value });
    }
  }
  return merged;
}

const HOUR_MS = 60 * 60 * 1000;
const WINDOW_UNIT_MS = { h: HOUR_MS, d: 24 * HOUR_MS, w: 7 * 24 * HOUR_MS } as const;
const DEFAULT_BASELINE_WINDOW_MS = 7 * WINDOW_UNIT_MS.d;

/** "7d", "12h" or "2w" in milliseconds; anything else counts as the default of 7 days. */
export function baselineWindowMs({ window }: { window: string | undefined }): number {
  const match = /^\s*(\d+)\s*([hdw])\s*$/i.exec(window ?? "");
  const amount = Number(match?.[1]);
  const unit = match?.[2]?.toLowerCase();
  if (!match || amount === 0) return DEFAULT_BASELINE_WINDOW_MS;
  const unitMs =
    unit === "h" ? WINDOW_UNIT_MS.h : unit === "w" ? WINDOW_UNIT_MS.w : WINDOW_UNIT_MS.d;
  return amount * unitMs;
}

/**
 * The settings that apply to a whole assignment (one check on one system): the
 * system's own value, else the check's, else the default.
 */
export function resolveAssignmentSettings({
  templateConfig,
  assignmentConfig,
}: {
  templateConfig: AnomalySettings | undefined;
  assignmentConfig: PartialAnomalySettings | undefined;
}): { notify: boolean; baselineWindowMs: number } {
  return {
    notify: assignmentConfig?.notify ?? templateConfig?.notify ?? true,
    baselineWindowMs: baselineWindowMs({
      window: assignmentConfig?.baselineWindow ?? templateConfig?.baselineWindow,
    }),
  };
}

/**
 * Resolves the effective anomaly detection config for a specific field path.
 *
 * Resolution order (highest to lowest precedence), for each key on its own, so
 * a system that changes one key keeps the check's values for the others:
 * 1. Assignment field override
 * 2. Template field override
 * 3. Schema annotation (plugin-author default)
 * 4. Engine fallback constant
 *
 * Globals were removed in favor of per-field configuration only. Plugin
 * defaults are tuned per-field with awareness of each metric's unit and
 * nature, so a single global multiplier across heterogeneous fields would
 * be meaningless. Templates and assignments influence detection through
 * `fieldOverrides`; the only true global on `AnomalySettings` is the master
 * `enabled` toggle (and the `baselineWindow` / `notify` knobs which are
 * inherently scoped to the whole assignment).
 */
export function resolveEffectiveConfig(
  path: string,
  templateConfig?: AnomalySettings,
  assignmentConfig?: Partial<AnomalySettings>,
  schemaDefaults?: SchemaDefaults
): EffectiveConfig {
  const systemField = fieldOverrideFor({
    fieldOverrides: assignmentConfig?.fieldOverrides,
    path,
  });
  const fieldConfig = mergeFieldConfigs([
    fieldOverrideFor({ fieldOverrides: templateConfig?.fieldOverrides, path }),
    systemField,
  ]);

  // The master toggle is not a per-field setting: a field override can opt a
  // field out, and turning detection off for one system also stops the fields
  // the check itself switches on.
  const enabled =
    systemField?.enabled ??
    (assignmentConfig?.enabled === false
      ? false
      : (fieldConfig.enabled ??
        assignmentConfig?.enabled ??
        templateConfig?.enabled ??
        ANOMALY_ENGINE_DEFAULTS.enabled));

  // A field override is a level of the sensitivity scale; plugin defaults
  // are already band multipliers.
  const sensitivity = (fieldConfig.sensitivity === undefined
    ? undefined
    : sensitivityMultiplier(fieldConfig.sensitivity))
    ?? schemaDefaults?.sensitivity
    ?? ANOMALY_ENGINE_DEFAULTS.sensitivity;

  const confirmationWindow = fieldConfig.confirmationWindow
    ?? schemaDefaults?.confirmationWindow
    ?? ANOMALY_ENGINE_DEFAULTS.confirmationWindow;

  const direction = fieldConfig.direction;

  const driftEnabled = fieldConfig.driftEnabled
    ?? schemaDefaults?.driftEnabled
    ?? ANOMALY_ENGINE_DEFAULTS.driftEnabled;

  const driftThreshold = fieldConfig.driftThreshold
    ?? schemaDefaults?.driftThreshold
    ?? ANOMALY_ENGINE_DEFAULTS.driftThreshold;

  const minAbsoluteDelta = fieldConfig.minAbsoluteDelta
    ?? schemaDefaults?.minAbsoluteDelta
    ?? ANOMALY_ENGINE_DEFAULTS.minAbsoluteDelta;

  const minRelativeDelta = fieldConfig.minRelativeDelta
    ?? schemaDefaults?.minRelativeDelta
    ?? ANOMALY_ENGINE_DEFAULTS.minRelativeDelta;

  return {
    enabled,
    sensitivity,
    confirmationWindow,
    direction,
    driftEnabled,
    driftThreshold,
    minAbsoluteDelta,
    minRelativeDelta,
  };
}
