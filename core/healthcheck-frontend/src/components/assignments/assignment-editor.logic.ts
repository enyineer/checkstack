import {
  DEFAULT_NOTIFICATION_POLICY,
  DEFAULT_RETENTION_CONFIG,
  MAX_RECOVERY_SECONDS,
  MIN_RECOVERY_SECONDS,
  healthCheckRecoveryMs,
} from "@checkstack/healthcheck-common";
import type {
  AssociateHealthCheck,
  NotificationPolicy,
  RetentionConfig,
  StateThresholds,
} from "@checkstack/healthcheck-common";
import type { RetentionData } from "./RetentionPanel";

/**
 * Pure state/merge logic for the check editor's Assignment section (DOM-free).
 * Extracted from the former system-centric AssignmentIDEPage so the panels
 * stay dumb and the merge semantics are unit-testable.
 */

/**
 * One assignment row of a configuration, as returned by
 * `getConfigurationAssignments` (systemName omitted where irrelevant).
 */
export interface AssignmentDetails {
  systemId: string;
  enabled: boolean;
  stateThresholds?: StateThresholds;
  satelliteIds?: string[];
  /** null = all current environments; [] = opt out; non-empty = those ids. */
  environmentIds?: string[] | null;
  includeLocal: boolean;
  notificationPolicy?: NotificationPolicy;
  /** Recovery time in seconds; null = Automatic. */
  recoverySeconds?: number | null;
}

/**
 * A typed run count (window size, failures before a state change): a whole
 * number, or `fallback` for an empty or non-numeric input. Not clamped while
 * typing (typing 20 passes through 2); {@link runCountError} reports a count
 * outside the schema bounds.
 */
export function parseRunCount({ raw, fallback }: { raw: string; fallback: number }): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/** Why a run count is outside the threshold schema's bounds, or `undefined`. */
export function runCountError({
  value,
  min,
  max,
}: {
  value: number;
  min: number;
  max?: number;
}): string | undefined {
  if (value < min) return `Must be at least ${min}.`;
  if (max !== undefined && value > max) return `Must be at most ${max}.`;
  return undefined;
}

/** Whether a threshold configuration's run counts are all inside the schema bounds. */
export function thresholdCountsValid({ thresholds }: { thresholds: StateThresholds }): boolean {
  const failures = [thresholds.degraded.minFailureCount, thresholds.unhealthy.minFailureCount];
  if (failures.some((value) => runCountError({ value, min: 1 }) !== undefined)) return false;
  return thresholds.mode !== "window" || runCountError({ value: thresholds.windowSize, min: 3, max: 100 }) === undefined;
}

/** A recovery time as stored: whole seconds, clamped to 1 minute .. 24 hours. */
export function clampRecoverySeconds({ seconds }: { seconds: number }): number {
  return Math.min(MAX_RECOVERY_SECONDS, Math.max(MIN_RECOVERY_SECONDS, Math.round(seconds)));
}

/** Whether a recovery time is one the server accepts (whole seconds, 1 min .. 24 h). */
export function isValidRecoverySeconds({ seconds }: { seconds: number }): boolean {
  return (
    Number.isInteger(seconds) &&
    seconds >= MIN_RECOVERY_SECONDS &&
    seconds <= MAX_RECOVERY_SECONDS
  );
}

/** What Automatic resolves to for a check running every `intervalSeconds`. */
export function describeAutomaticRecovery({
  intervalSeconds,
}: {
  intervalSeconds: number;
}): { seconds: number; label: string } {
  const seconds = healthCheckRecoveryMs({ recoverySeconds: null, intervalSeconds }) / 1000;
  const minutes = Math.round((seconds / 60) * 10) / 10;
  return { seconds, label: `${minutes} min for this check` };
}

/**
 * Build the FULL `associateSystem` body (an upsert of the whole assignment)
 * from an existing row plus a partial patch. Centralises what used to be
 * seven hand-rolled body copies: every field the operator did not touch is
 * carried over verbatim, and the `environmentIds` null/[]/list distinction is
 * preserved (a `??` here would silently turn "all environments" into a
 * dropped field).
 */
export function buildAssociationBody({
  configurationId,
  assignment,
  patch = {},
}: {
  configurationId: string;
  assignment: AssignmentDetails;
  patch?: Partial<Omit<AssociateHealthCheck, "configurationId">>;
}): AssociateHealthCheck {
  const body: AssociateHealthCheck = {
    configurationId,
    enabled: assignment.enabled,
    stateThresholds: assignment.stateThresholds,
    satelliteIds: assignment.satelliteIds,
    environmentIds: assignment.environmentIds,
    includeLocal: assignment.includeLocal,
    notificationPolicy: assignment.notificationPolicy,
    // Carried over so saving another panel never resets it to Automatic.
    recoverySeconds: assignment.recoverySeconds ?? null,
  };
  for (const [key, value] of Object.entries(patch)) {
    // Patches assign explicitly-provided keys even when the value is
    // `undefined` (e.g. clearing `notificationPolicy` back to platform
    // defaults) — a spread would do the same, but this keeps `environmentIds:
    // null` distinguishable from "not patched" for readers.
    (body as Record<string, unknown>)[key] = value;
  }
  return body;
}

/**
 * Resolve what the Notifications panel shows for one assignment: the draft
 * being edited, else the persisted override, else the platform defaults.
 * `isOverridden` is true while a draft exists OR the persisted assignment
 * carries its own policy - both mean "not inheriting".
 */
export function resolveNotificationPolicyView({
  draft,
  persisted,
  platformDefaults,
}: {
  draft: NotificationPolicy | undefined;
  persisted: NotificationPolicy | undefined;
  platformDefaults: NotificationPolicy | undefined;
}): { policy: NotificationPolicy; isOverridden: boolean } {
  return {
    policy:
      draft ?? persisted ?? platformDefaults ?? DEFAULT_NOTIFICATION_POLICY,
    isOverridden: draft !== undefined || persisted !== undefined,
  };
}

/**
 * Seed the retention editor's local state from a fetched per-assignment
 * retention config. `null`/absent means "using platform defaults" - the
 * defaults are shown as editable values with `isCustom: false`.
 */
export function seedRetentionData(
  retentionConfig: RetentionConfig | null | undefined,
): RetentionData {
  return {
    rawRetentionDays:
      retentionConfig?.rawRetentionDays ??
      DEFAULT_RETENTION_CONFIG.rawRetentionDays,
    hourlyRetentionDays:
      retentionConfig?.hourlyRetentionDays ??
      DEFAULT_RETENTION_CONFIG.hourlyRetentionDays,
    dailyRetentionDays:
      retentionConfig?.dailyRetentionDays ??
      DEFAULT_RETENTION_CONFIG.dailyRetentionDays,
    isCustom: !!retentionConfig,
  };
}

/**
 * The explicit environment-id set to seed "specific" mode from: the current
 * explicit selection when one exists, else all of the system's current
 * environments (a sensible starting point for narrowing).
 */
export function seedSpecificEnvironmentIds({
  environmentIds,
  systemEnvironmentIds,
}: {
  environmentIds: string[] | null | undefined;
  systemEnvironmentIds: string[];
}): string[] {
  return environmentIds && environmentIds.length > 0
    ? environmentIds
    : systemEnvironmentIds;
}
