import { z } from "zod";
import { field, type AnomalySensitivityMultiplier } from "@checkstack/common";

/**
 * The sensitivity scale of anomaly detection, from the most alerts to the
 * fewest. People (and agents, and GitOps YAML) pick a level; the engine turns
 * it into the band multiplier on μ ± 3σ with {@link sensitivityMultiplier}.
 */
export const ANOMALY_SENSITIVITY_LEVELS = [
  "very-high",
  "high",
  "normal",
  "reduced",
  "low",
  "very-low",
  "minimal",
] as const;

export type AnomalySensitivity = (typeof ANOMALY_SENSITIVITY_LEVELS)[number];

/**
 * The band multiplier of each level. Every multiplier of the shared scale
 * (`ANOMALY_SENSITIVITY_MULTIPLIERS`, which plugin defaults are typed from)
 * has exactly one level, so a plugin default always reads as a level.
 */
export const ANOMALY_SENSITIVITY_MULTIPLIER: Readonly<
  Record<AnomalySensitivity, AnomalySensitivityMultiplier>
> = {
  "very-high": 0.5,
  high: 0.7,
  normal: 1,
  reduced: 1.5,
  low: 2,
  "very-low": 2.5,
  minimal: 3,
};

/** Labels people read for each level (also served to agents). */
export const ANOMALY_SENSITIVITY_LABELS: Readonly<
  Record<AnomalySensitivity, { label: string; description: string }>
> = {
  "very-high": {
    label: "Very high",
    description: "Flags small deviations. The most alerts (band x0.5).",
  },
  high: {
    label: "High",
    description: "Catches deviations early, for critical metrics (band x0.7).",
  },
  normal: {
    label: "Normal",
    description: "The engine default (band x1).",
  },
  reduced: {
    label: "Reduced",
    description: "Ignores moderate swings on bursty metrics (band x1.5).",
  },
  low: {
    label: "Low",
    description: "Only clear, large deviations alert (band x2).",
  },
  "very-low": {
    label: "Very low",
    description: "Only very large deviations alert (band x2.5).",
  },
  minimal: {
    label: "Minimal",
    description: "Only extreme deviations alert. The fewest alerts (band x3).",
  },
};

/** The band multiplier the engine applies for a level. */
export function sensitivityMultiplier(level: AnomalySensitivity): AnomalySensitivityMultiplier {
  return ANOMALY_SENSITIVITY_MULTIPLIER[level];
}

/**
 * The level of a stored or legacy band multiplier: the nearest step of the
 * scale (midpoints round to the wider band). Before 1.0 sensitivity was a free
 * number from a slider (0.5 to 3, step 0.1); migration 0010 and the
 * `Versioned` v1 -> v2 step convert stored values with this function, and the
 * schema accepts a number from older API clients and GitOps YAML through it.
 *
 * Keep in step with the CASE in `core/anomaly-backend/drizzle/0010_*.sql`
 * (pinned by the migration's integration test).
 */
export function sensitivityFromMultiplier(multiplier: number): AnomalySensitivity {
  if (!Number.isFinite(multiplier) || multiplier < 0.6) return "very-high";
  if (multiplier < 0.85) return "high";
  if (multiplier < 1.25) return "normal";
  if (multiplier < 1.75) return "reduced";
  if (multiplier < 2.25) return "low";
  if (multiplier < 2.75) return "very-low";
  return "minimal";
}

/** The level a plugin's numeric default reads as (exact for every scale step). */
export function sensitivityLevelOf(multiplier: AnomalySensitivityMultiplier): AnomalySensitivity {
  const level = ANOMALY_SENSITIVITY_LEVELS.find(
    (candidate) => ANOMALY_SENSITIVITY_MULTIPLIER[candidate] === multiplier,
  );
  return level ?? sensitivityFromMultiplier(multiplier);
}

/**
 * The `sensitivity` field of a field override: a labelled level. A number
 * (the pre-1.0 multiplier) is still accepted and converted to its level, so
 * older API clients and existing GitOps YAML (`sensitivity: 2`) keep working.
 */
export function anomalySensitivityField() {
  return z.preprocess(
    (value: AnomalySensitivity | number) =>
      typeof value === "number" ? sensitivityFromMultiplier(value) : value,
    field.enum(ANOMALY_SENSITIVITY_LEVELS, {
      label: "Sensitivity",
      description:
        "How far a value may move from its baseline before it counts as unusual. Higher sensitivity means more alerts.",
      labels: ANOMALY_SENSITIVITY_LABELS,
    }),
  );
}
