import { z } from "zod";
import type { VersionedRecord } from "@checkstack/common";
import { migrationChain, Versioned } from "@checkstack/common";
import {
  AnomalySettingsSchema,
  PartialAnomalySettingsSchema,
  sensitivityFromMultiplier,
  sensitivityMultiplier,
} from "@checkstack/anomaly-common";
import type {
  AnomalyFieldConfig,
  AnomalySettings,
  PartialAnomalySettings,
} from "@checkstack/anomaly-common";

/**
 * Envelope schema for the stored versioned record. Stored configs come back
 * from the jsonb column typed as `unknown`, so we validate the wrapper shape
 * (`{ version, data }`) before handing it to `Versioned.parseRecord`, which
 * then migrates + validates the inner `data` against the strategy schema.
 */
const versionedEnvelopeSchema = z.object({
  version: z.number(),
  data: z.unknown(),
  migratedAt: z.date().optional(),
  originalVersion: z.number().optional(),
});

/**
 * Narrow a stored jsonb config (`unknown`) into a {@link VersionedRecord}
 * envelope so it can be passed to `Versioned.parse`/`parseRecord`.
 */
export function toVersionedRecord(stored: unknown): VersionedRecord<unknown> {
  return versionedEnvelopeSchema.parse(stored);
}

/**
 * A field override as stored in version 1: `sensitivity` was the raw band
 * multiplier from a slider (0.5 to 3).
 */
interface AnomalyFieldConfigV1 extends Omit<AnomalyFieldConfig, "sensitivity"> {
  sensitivity?: number;
}

/** Template settings as stored in version 1. */
export interface AnomalySettingsV1 extends Omit<AnomalySettings, "fieldOverrides"> {
  fieldOverrides?: Record<string, AnomalyFieldConfigV1>;
}

/** Assignment overrides as stored in version 1. */
export interface PartialAnomalySettingsV1
  extends Omit<PartialAnomalySettings, "fieldOverrides" | "sensitivity"> {
  sensitivity?: number;
  fieldOverrides?: Record<string, AnomalyFieldConfigV1>;
}

/** v1 -> v2 for one field override: the multiplier becomes its level. */
export function migrateFieldOverrideV1(override: AnomalyFieldConfigV1): AnomalyFieldConfig {
  const { sensitivity, ...rest } = override;
  return sensitivity === undefined
    ? rest
    : { ...rest, sensitivity: sensitivityFromMultiplier(sensitivity) };
}

function migrateFieldOverridesV1(
  overrides: Record<string, AnomalyFieldConfigV1> | undefined,
): Record<string, AnomalyFieldConfig> | undefined {
  if (overrides === undefined) return undefined;
  return Object.fromEntries(
    Object.entries(overrides).map(([path, override]) => [path, migrateFieldOverrideV1(override)]),
  );
}

const SENSITIVITY_STEP_DESCRIPTION =
  "Sensitivity becomes a labeled level (very-high .. minimal) instead of a band multiplier";

/**
 * Template-level anomaly settings. Version 2 holds `sensitivity` as a level of
 * the sensitivity scale. The database keeps version 1 (see
 * {@link storedAnomalySettings}), which the v1 -> v2 step converts on read.
 */
export const anomalySettingsConfig = new Versioned<AnomalySettings>({
  version: 2,
  schema: AnomalySettingsSchema,
  migrations: migrationChain<AnomalySettingsV1>({
    examples: [
      {
        enabled: true,
        baselineWindow: "7d",
        notify: true,
        fieldOverrides: {
          responseTimeMs: { sensitivity: 2, confirmationWindow: 3, direction: "lower-is-better" },
          statusCode: { enabled: false },
        },
      },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: SENSITIVITY_STEP_DESCRIPTION,
    migrate: (v1): AnomalySettings => {
      const { fieldOverrides: v1Overrides, ...rest } = v1;
      const fieldOverrides = migrateFieldOverridesV1(v1Overrides);
      return { ...rest, ...(fieldOverrides === undefined ? {} : { fieldOverrides }) };
    },
  }),
});

/**
 * Versioned config for assignment-level overrides, stored alongside the
 * template config and migrated/validated on read via {@link Versioned.parseRecord}.
 * Version 2 stores `sensitivity` (top-level and per field) as a level.
 */
export const anomalyAssignmentConfig = new Versioned<PartialAnomalySettings>({
  version: 2,
  schema: PartialAnomalySettingsSchema,
  migrations: migrationChain<PartialAnomalySettingsV1>({
    examples: [
      { notify: false, fieldOverrides: { responseTimeMs: { sensitivity: 3 } } },
      { sensitivity: 0.7, enabled: true },
    ],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: SENSITIVITY_STEP_DESCRIPTION,
    migrate: (v1): PartialAnomalySettings => {
      const { sensitivity, fieldOverrides: v1Overrides, ...rest } = v1;
      const fieldOverrides = migrateFieldOverridesV1(v1Overrides);
      return {
        ...rest,
        ...(sensitivity === undefined
          ? {}
          : { sensitivity: sensitivityFromMultiplier(sensitivity) }),
        ...(fieldOverrides === undefined ? {} : { fieldOverrides }),
      };
    },
  }),
});

/**
 * The records written to the database: version 1 with band multipliers, which
 * the 0.149.0 pods of a rolling update can read. A record they cannot read made
 * them detect with the defaults, so a check with detection or notifications
 * switched off alerted anyway. Reading it here runs the v1 -> v2 step, and each
 * level survives the round trip. Migration 0011 rewrote stored rows.
 */
export function storedAnomalySettings(
  settings: AnomalySettings,
): VersionedRecord<AnomalySettingsV1> {
  const { fieldOverrides, ...rest } = settings;
  return {
    version: 1,
    data: {
      ...rest,
      ...(fieldOverrides === undefined
        ? {}
        : { fieldOverrides: toMultiplierOverrides(fieldOverrides) }),
    },
  };
}

export function storedAnomalyAssignment(
  settings: PartialAnomalySettings,
): VersionedRecord<PartialAnomalySettingsV1> {
  const { sensitivity, fieldOverrides, ...rest } = settings;
  return {
    version: 1,
    data: {
      ...rest,
      ...(sensitivity === undefined
        ? {}
        : { sensitivity: sensitivityMultiplier(sensitivity) }),
      ...(fieldOverrides === undefined
        ? {}
        : { fieldOverrides: toMultiplierOverrides(fieldOverrides) }),
    },
  };
}

function toMultiplierOverrides(
  overrides: Record<string, AnomalyFieldConfig>,
): Record<string, AnomalyFieldConfigV1> {
  return Object.fromEntries(
    Object.entries(overrides).map(([path, { sensitivity, ...rest }]) => [
      path,
      sensitivity === undefined
        ? rest
        : { ...rest, sensitivity: sensitivityMultiplier(sensitivity) },
    ]),
  );
}
