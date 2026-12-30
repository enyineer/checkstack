/**
 * Check-level assignment defaults with per-system overrides.
 *
 * A health check carries `assignmentDefaults`: the thresholds, recovery time,
 * locations, environments, notification policy and retention every system it
 * is assigned to uses unless that system overrides them. Each assignment row
 * records which of these settings it INHERITS (`inheritedFields`); the others
 * are explicit per-system overrides.
 *
 * The assignment row always stores the EFFECTIVE value (materialized): every
 * reader of an assignment (scheduler, executor, state evaluator, retention job,
 * satellite sync, notification policy) keeps reading the row as before. When
 * the defaults change, every inheriting row is rewritten in the same write.
 *
 * Absent default = the platform default (exactly what an assignment without a
 * value of its own did before check-level defaults existed).
 */
import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";
import {
  NotificationPolicySchema,
  RecoverySecondsSchema,
  RetentionConfigSchema,
  StateThresholdsSchema,
  type NotificationPolicy,
  type RetentionConfig,
  type StateThresholds,
} from "./schemas-assignment";

/** The per-system settings that can follow the check's defaults. */
export const INHERITABLE_ASSIGNMENT_FIELDS = [
  "thresholds",
  "recovery",
  "locations",
  "environments",
  "notifications",
  "retention",
] as const;

export const InheritableAssignmentFieldSchema = z
  .enum(INHERITABLE_ASSIGNMENT_FIELDS)
  .describe(
    "A per-system setting that follows the check's defaults: thresholds, recovery, locations (core + satellites), environments, notifications or retention.",
  );
export type InheritableAssignmentField = z.infer<
  typeof InheritableAssignmentFieldSchema
>;

/** Sentence-case labels, shared by the editor and AI summaries. */
export const INHERITABLE_FIELD_LABELS: Record<InheritableAssignmentField, string> = {
  thresholds: "Status thresholds",
  recovery: "Recovery time",
  locations: "Locations",
  environments: "Environments",
  notifications: "Notifications",
  retention: "Data retention",
};

/**
 * The check-level defaults. Every key is optional: an absent key means the
 * platform default (consecutive 2 / 5 thresholds, Automatic recovery, the core
 * only, all environments, platform notification defaults, default retention).
 */
export const AssignmentDefaultsSchema = z
  .object({
    stateThresholds: StateThresholdsSchema.optional().describe(
      "Default status thresholds for every system. Omit for the platform default (degraded after 2, unhealthy after 5 failed runs in a row).",
    ),
    recoverySeconds: RecoverySecondsSchema.optional(),
    includeLocal: z
      .boolean()
      .optional()
      .describe("Run from the Checkstack server (default true)."),
    satelliteIds: z
      .array(ResourceIdSchema)
      .max(100)
      .optional()
      .describe("Satellites that also run the check, by id."),
    environmentIds: z
      .array(ResourceIdSchema)
      .max(200)
      .nullable()
      .optional()
      .describe(
        "Environments to run for: null or omitted = every environment the system belongs to, [] = once without an environment, ids = only those.",
      ),
    notificationPolicy: NotificationPolicySchema.optional(),
    retentionConfig: RetentionConfigSchema.optional().describe(
      "How long run data is kept. Omit for the platform default (7 days raw, 30 hourly, 365 daily).",
    ),
  })
  .describe(
    "Settings every assigned system uses unless it overrides them: thresholds, recovery time, locations, environments, notifications and retention.",
  );
export type AssignmentDefaults = z.infer<typeof AssignmentDefaultsSchema>;

/** The materialized per-system values an assignment row stores. */
export interface AssignmentValues {
  stateThresholds: StateThresholds | null;
  recoverySeconds: number | null;
  includeLocal: boolean;
  satelliteIds: string[] | null;
  environmentIds: string[] | null;
  notificationPolicy: NotificationPolicy | null;
  retentionConfig: RetentionConfig | null;
}

/** The values of the inheritable settings when the check sets no default. */
export const PLATFORM_ASSIGNMENT_VALUES: AssignmentValues = {
  stateThresholds: null,
  recoverySeconds: null,
  includeLocal: true,
  satelliteIds: null,
  environmentIds: null,
  notificationPolicy: null,
  retentionConfig: null,
};

/** The effective values the defaults give a system that inherits everything. */
export function valuesFromDefaults(
  defaults: AssignmentDefaults | null | undefined,
): AssignmentValues {
  const d = defaults ?? {};
  return {
    stateThresholds: d.stateThresholds ?? null,
    recoverySeconds: d.recoverySeconds ?? null,
    includeLocal: d.includeLocal ?? true,
    satelliteIds: d.satelliteIds && d.satelliteIds.length > 0 ? [...d.satelliteIds] : null,
    environmentIds: d.environmentIds === undefined ? null : d.environmentIds,
    notificationPolicy: d.notificationPolicy ?? null,
    retentionConfig: d.retentionConfig ?? null,
  };
}

/**
 * Apply the defaults to an assignment: the inherited settings take the
 * defaults' values, the overridden ones keep `current`.
 */
export function applyInheritedValues({
  current,
  defaults,
  inherited,
}: {
  current: AssignmentValues;
  defaults: AssignmentDefaults | null | undefined;
  inherited: ReadonlyArray<InheritableAssignmentField>;
}): AssignmentValues {
  const fromDefaults = valuesFromDefaults(defaults);
  const set = new Set(inherited);
  return {
    stateThresholds: set.has("thresholds") ? fromDefaults.stateThresholds : current.stateThresholds,
    recoverySeconds: set.has("recovery") ? fromDefaults.recoverySeconds : current.recoverySeconds,
    includeLocal: set.has("locations") ? fromDefaults.includeLocal : current.includeLocal,
    satelliteIds: set.has("locations") ? fromDefaults.satelliteIds : current.satelliteIds,
    environmentIds: set.has("environments") ? fromDefaults.environmentIds : current.environmentIds,
    notificationPolicy: set.has("notifications")
      ? fromDefaults.notificationPolicy
      : current.notificationPolicy,
    retentionConfig: set.has("retention") ? fromDefaults.retentionConfig : current.retentionConfig,
  };
}

/** Which settings an assignment write names explicitly. */
export interface ProvidedAssignmentSettings {
  stateThresholds?: unknown;
  recoverySeconds?: unknown;
  satelliteIds?: unknown;
  /** With `satelliteIds` one setting, the locations: naming either names it. */
  includeLocal?: unknown;
  environmentIds?: unknown;
  notificationPolicy?: unknown;
  retentionConfig?: unknown;
}

/** The settings a write names (a defined value = an explicit override). */
export function providedFields(
  body: ProvidedAssignmentSettings,
): Set<InheritableAssignmentField> {
  const provided = new Set<InheritableAssignmentField>();
  if (body.stateThresholds !== undefined) provided.add("thresholds");
  if (body.recoverySeconds !== undefined) provided.add("recovery");
  if (body.satelliteIds !== undefined || body.includeLocal !== undefined) provided.add("locations");
  if (body.environmentIds !== undefined) provided.add("environments");
  if (body.notificationPolicy !== undefined) provided.add("notifications");
  if (body.retentionConfig !== undefined) provided.add("retention");
  return provided;
}

/**
 * The inherited settings after an assignment write.
 *
 * - `inherit` given: exactly that list (the editor and the AI say it).
 * - Otherwise a NEW assignment inherits every setting the write does not name,
 *   and an EXISTING one keeps what it inherited minus what the write names.
 */
export function resolveInheritedFields({
  inherit,
  provided,
  existing,
}: {
  inherit: ReadonlyArray<InheritableAssignmentField> | undefined;
  provided: ReadonlySet<InheritableAssignmentField>;
  /** The row's current list; undefined for a new assignment. */
  existing: ReadonlyArray<InheritableAssignmentField> | undefined;
}): InheritableAssignmentField[] {
  if (inherit) return INHERITABLE_ASSIGNMENT_FIELDS.filter((f) => inherit.includes(f));
  const base = existing ?? INHERITABLE_ASSIGNMENT_FIELDS;
  return INHERITABLE_ASSIGNMENT_FIELDS.filter((f) => base.includes(f) && !provided.has(f));
}

/** Lenient read of a stored inherited-fields list (unknown entries dropped). */
export function readInheritedFields(stored: unknown): InheritableAssignmentField[] {
  if (!Array.isArray(stored)) return [];
  return INHERITABLE_ASSIGNMENT_FIELDS.filter((f) => stored.includes(f));
}
