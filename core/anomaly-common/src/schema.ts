import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineFieldKind, defineForm, field } from "@checkstack/common";
import { anomalySensitivityField } from "./sensitivity";

export const ANOMALY_DIRECTIONS = [
  "higher-is-better",
  "lower-is-better",
  "deviation",
  "dominance",
] as const;
export const AnomalyDirectionSchema = z.enum(ANOMALY_DIRECTIONS);
export type AnomalyDirection = z.infer<typeof AnomalyDirectionSchema>;

export const AnomalyStateSchema = z.enum([
  "suspicious",
  "anomaly",
  "recovered",
]);
export type AnomalyState = z.infer<typeof AnomalyStateSchema>;

export const AnomalyKindSchema = z.enum(["spike", "drift"]);
export type AnomalyKind = z.infer<typeof AnomalyKindSchema>;

export const FieldBaselineSchema = z.object({
  mean: z.number(),
  stdDev: z.number(),
  trendSlope: z.number(),
  sampleCount: z.number(),
  computedAt: z.string(), // ISO timestamp
  dominantValue: z.union([z.string(), z.boolean(), z.number()]).optional(),
  dominantRatio: z.number().optional(),
});
export type FieldBaseline = z.infer<typeof FieldBaselineSchema>;

export const AnomalyMetadataSchema = z
  .object({
    trendData: z.record(z.string(), z.unknown()).optional(),
    relatedAnomalies: z.array(z.string()).optional(), // UUIDs
    /**
     * Rolling window of the most recent healthy numeric samples, used by the
     * self-resolution path (PART A) to decide that the metric has settled at a
     * new stable level even while it is still anomalous against the stale
     * baseline. Oldest-first; capped at {@link STABLE_RESOLUTION_RUN_COUNT}.
     */
    recentSamples: z.array(z.number()).optional(),
    /**
     * Count of consecutive baseline-analyzer runs in which a confirmed drift
     * anomaly's slope has been flat relative to the (new) mean. Used by the
     * drift self-resolution path.
     */
    stableDriftRunCount: z.number().optional(),
    /**
     * Set when a spike ended because the metric settled at a new level that the
     * baseline has not caught up with. While the value stays near this level it
     * counts as normal, or the same level would be reported again and again.
     * Removed once the value is normal for the baseline.
     */
    settledLevel: z.number().optional(),
    /** The same for a drift that ended because the trend went flat. */
    settledDrift: z.boolean().optional(),
  })
  .catchall(z.unknown());
export type AnomalyMetadata = z.infer<typeof AnomalyMetadataSchema>;

/**
 * A relative change floor stored as a fraction of the baseline (0.1 = 10%)
 * and edited as a percentage. anomaly-frontend contributes its renderer;
 * agents see a non-negative number.
 */
export const anomalyRelativeChangeKind = defineFieldKind({
  plugin: pluginMetadata,
  id: "relative-change",
  valueSchema: z.number().nonnegative(),
  fallback: "json",
});

/** Labels of each detection direction (the "What is bad" of a field). */
export const ANOMALY_DIRECTION_LABELS: Readonly<
  Record<AnomalyDirection, { label: string; description: string }>
> = {
  "lower-is-better": {
    label: "Lower is better",
    description: "Alert when the value rises (latency, errors).",
  },
  "higher-is-better": {
    label: "Higher is better",
    description: "Alert when the value drops (success rate, uptime).",
  },
  deviation: {
    label: "Either direction",
    description: "Alert on any unusual move (traffic, player count).",
  },
  dominance: {
    label: "One steady value",
    description: "Alert when a stable value (a status) changes.",
  },
};

/** Sections of the per-field override form. */
export const ANOMALY_FIELD_SECTIONS = {
  detection: { id: "detection", title: "Detection" },
  drift: {
    id: "drift",
    title: "Slow changes",
    description: "Catches a value that gets worse little by little, without one sudden jump.",
  },
} as const;

/**
 * One result field's anomaly settings. Every key is optional: an unset key
 * follows the health check's template, then the collector's default for the
 * field, then the engine default. Rendered row by row by the anomaly editor
 * (`SchemaForm`'s field system) and served to agents and GitOps as is.
 */
export const AnomalyFieldConfigSchema = z.object({
  enabled: field
    .boolean({
      label: "Watch this value",
      description: "Turn off to get no anomalies for it.",
      section: ANOMALY_FIELD_SECTIONS.detection.id,
    })
    .optional(),
  sensitivity: anomalySensitivityField().optional(),
  direction: field
    .enum(ANOMALY_DIRECTIONS, {
      label: "What is bad",
      description:
        "Which direction of change is bad. Leave it unset to use what the check item recommends.",
      labels: ANOMALY_DIRECTION_LABELS,
      section: ANOMALY_FIELD_SECTIONS.detection.id,
    })
    .optional(),
  confirmationWindow: field
    .number({
      label: "Confirm after",
      description:
        "Unusual runs in a row before an anomaly is raised. More runs mean fewer alerts from single outliers.",
      unit: "runs",
      integer: true,
      section: ANOMALY_FIELD_SECTIONS.detection.id,
    })
    .optional(),
  minAbsoluteDelta: field
    .number({
      label: "Smallest change",
      description:
        "Only alert when the value differs from the usual one by at least this much, in the unit of the field. 0 turns this off.",
      min: 0,
      section: ANOMALY_FIELD_SECTIONS.detection.id,
      advanced: true,
    })
    .optional(),
  minRelativeDelta: field
    .custom(anomalyRelativeChangeKind, {
      label: "Smallest change in percent",
      description:
        "Only alert when the change is at least this share of the usual value. 0 turns this off.",
      section: ANOMALY_FIELD_SECTIONS.detection.id,
      advanced: true,
    })
    .optional(),
  driftEnabled: field
    .boolean({
      label: "Watch for slow changes",
      description: "Raise an anomaly when the value slowly moves away from what is usual.",
      section: ANOMALY_FIELD_SECTIONS.drift.id,
    })
    .optional(),
  driftThreshold: field
    .number({
      label: "Slow change limit",
      description:
        "How far the value must move over the learned period, in standard deviations (σ), times the sensitivity. Higher means only larger changes count.",
      unit: "σ",
      section: ANOMALY_FIELD_SECTIONS.drift.id,
      advanced: true,
    })
    .optional(),
});
export type AnomalyFieldConfig = z.infer<typeof AnomalyFieldConfigSchema>;
/** What a caller may send: `sensitivity` also accepts a legacy multiplier. */
export type AnomalyFieldConfigInput = z.input<typeof AnomalyFieldConfigSchema>;

/** The per-field override form (one row of the anomaly editor). */
export const anomalyFieldConfigForm = defineForm(AnomalyFieldConfigSchema, {
  sections: [ANOMALY_FIELD_SECTIONS.detection, ANOMALY_FIELD_SECTIONS.drift],
});

export const AnomalySettingsSchema = z.object({
  enabled: z.boolean().default(true),
  baselineWindow: z.string().max(20).default("7d"),
  notify: z.boolean().default(true),
  fieldOverrides: z.record(z.string(), AnomalyFieldConfigSchema).optional(),
});
export type AnomalySettings = z.infer<typeof AnomalySettingsSchema>;

/**
 * Partial settings schema for assignment-level overrides. Only includes the
 * fields a user may explicitly override on a per-assignment basis, so every
 * field is optional. Stored as a versioned record alongside the template
 * config and migrated/validated on read.
 */
export const PartialAnomalySettingsSchema = z.object({
  enabled: z.boolean().optional(),
  /**
   * Unused by the engine since detection became per field (kept so stored
   * records and older clients still parse); a level like a field's.
   */
  sensitivity: anomalySensitivityField().optional(),
  confirmationWindow: z.number().int().optional(),
  baselineWindow: z.string().max(20).optional(),
  notify: z.boolean().optional(),
  driftEnabled: z.boolean().optional(),
  driftThreshold: z.number().optional(),
  fieldOverrides: z.record(z.string(), AnomalyFieldConfigSchema).optional(),
});
export type PartialAnomalySettings = z.infer<
  typeof PartialAnomalySettingsSchema
>;
