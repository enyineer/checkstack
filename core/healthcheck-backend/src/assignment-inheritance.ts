/**
 * Pure decisions behind check-level assignment defaults (see
 * `@checkstack/healthcheck-common`'s `assignment-defaults.ts`).
 *
 * An assignment row stores the EFFECTIVE value of every setting plus the list
 * of settings it inherits from the check's `assignmentDefaults`. These helpers
 * decide what a write stores ({@link resolveAssignmentWrite}), which rows a
 * defaults change rewrites ({@link planDefaultsPropagation}) and what a
 * retention write does ({@link resolveRetentionWrite}). The service only reads
 * rows, calls these and writes the result, so the behavior is tested here
 * without a database.
 */
import { isDeepStrictEqual } from "node:util";
import { mergePartialUpdate } from "@checkstack/common";
import {
  AssignmentDefaultsSchema,
  INHERITABLE_ASSIGNMENT_FIELDS,
  NotificationPolicySchema,
  RetentionConfigSchema,
  applyInheritedValues,
  providedFields,
  resolveInheritedFields,
  valuesFromDefaults,
  type AssignmentDefaults,
  type AssignmentValues,
  type InheritableAssignmentField,
  type NotificationPolicy,
  type RetentionConfig,
  type StateThresholds,
} from "@checkstack/healthcheck-common";

/** An assignment as stored: its effective values and what it inherits. */
export interface StoredAssignment {
  values: AssignmentValues;
  inheritedFields: InheritableAssignmentField[];
}

/** The per-system settings an associate / create-and-assign call sends. */
export interface AssignmentWriteBody {
  stateThresholds?: StateThresholds;
  /** `null` = Automatic (an explicit value); `undefined` = not sent. */
  recoverySeconds?: number | null;
  satelliteIds?: string[];
  /** `null` = every environment, `[]` = opt out; `undefined` = not sent. */
  environmentIds?: string[] | null;
  includeLocal?: boolean;
  notificationPolicy?: Partial<NotificationPolicy>;
}

/**
 * Read stored check-level defaults leniently: a row written by an older or
 * newer version, or a hand-edited one, never breaks a read. Anything that does
 * not parse counts as "no defaults" (the platform defaults).
 */
export function readAssignmentDefaults(
  stored: unknown,
): AssignmentDefaults | undefined {
  if (stored === null || stored === undefined) return undefined;
  const parsed = AssignmentDefaultsSchema.safeParse(stored);
  if (!parsed.success) return undefined;
  return normalizeAssignmentDefaults(parsed.data);
}

/**
 * Defaults without a deleted satellite, or `false` when the defaults do not
 * name it (nothing to write). Removing the last satellite drops the key, so
 * the defaults fall back to the platform's locations, like an assignment row.
 */
export function removeSatelliteFromDefaults({
  defaults,
  satelliteId,
}: {
  defaults: AssignmentDefaults | undefined;
  satelliteId: string;
}): AssignmentDefaults | undefined | false {
  if (!defaults?.satelliteIds?.includes(satelliteId)) return false;
  const satelliteIds = defaults.satelliteIds.filter((id) => id !== satelliteId);
  const { satelliteIds: _removed, ...rest } = defaults;
  return normalizeAssignmentDefaults(
    satelliteIds.length > 0 ? { ...rest, satelliteIds } : rest,
  );
}

/**
 * Drop absent keys; an empty object means "platform defaults" and is stored
 * as NULL, so a declarative writer that sends `{}` causes no diff.
 */
export function normalizeAssignmentDefaults(
  defaults: AssignmentDefaults | null | undefined,
): AssignmentDefaults | undefined {
  if (!defaults) return undefined;
  const entries = Object.entries(defaults).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return undefined;
  const parsed = AssignmentDefaultsSchema.safeParse(Object.fromEntries(entries));
  return parsed.success ? parsed.data : undefined;
}

/**
 * The values an associate call stores BEFORE inheritance is applied. An absent
 * setting keeps its stored value; a new assignment takes the platform value
 * (no thresholds, Automatic recovery, every environment, the core). `null` is a
 * value: Automatic recovery, every environment. Retention is never written by
 * an associate call.
 */
function explicitValues({
  existing,
  body,
  defaults,
}: {
  existing: AssignmentValues | undefined;
  body: AssignmentWriteBody;
  defaults: AssignmentDefaults | undefined;
}): AssignmentValues {
  // A new assignment that only says whether the server runs the check keeps
  // the check's default satellites.
  const defaultSatelliteIds =
    body.includeLocal === undefined ? null : valuesFromDefaults(defaults).satelliteIds;
  return {
    stateThresholds: body.stateThresholds ?? existing?.stateThresholds ?? null,
    recoverySeconds:
      body.recoverySeconds === undefined
        ? (existing?.recoverySeconds ?? null)
        : body.recoverySeconds,
    includeLocal: body.includeLocal ?? existing?.includeLocal ?? true,
    satelliteIds:
      body.satelliteIds ?? (existing ? existing.satelliteIds : defaultSatelliteIds),
    environmentIds:
      body.environmentIds === undefined
        ? (existing?.environmentIds ?? null)
        : body.environmentIds,
    notificationPolicy: body.notificationPolicy
      ? NotificationPolicySchema.parse(
          mergePartialUpdate({
            schema: NotificationPolicySchema,
            current: existing?.notificationPolicy ?? {},
            update: body.notificationPolicy,
          }),
        )
      : (existing?.notificationPolicy ?? null),
    retentionConfig: existing?.retentionConfig ?? null,
  };
}

/**
 * What an associate / create-and-assign write stores: the inherited list
 * (`resolveInheritedFields`) and the effective values, where the inherited
 * settings take the check defaults' values and the rest are written exactly
 * as before check-level defaults existed.
 */
export function resolveAssignmentWrite({
  existing,
  body,
  inherit,
  defaults,
}: {
  /** The stored row; undefined for a new assignment. */
  existing: StoredAssignment | undefined;
  body: AssignmentWriteBody;
  inherit: ReadonlyArray<InheritableAssignmentField> | undefined;
  defaults: AssignmentDefaults | undefined;
}): StoredAssignment {
  const inheritedFields = resolveInheritedFields({
    inherit,
    provided: providedFields(body),
    existing: existing?.inheritedFields,
  });
  const values = applyInheritedValues({
    current: explicitValues({ existing: existing?.values, body, defaults }),
    defaults,
    inherited: inheritedFields,
  });
  return { values, inheritedFields };
}

/**
 * The complete retention an update asks for: the days it names over the ones in
 * force (the stored value, else the platform default).
 */
export function mergeRetentionUpdate({
  current,
  update,
}: {
  current: RetentionConfig | null | undefined;
  update: Partial<RetentionConfig>;
}): RetentionConfig {
  return RetentionConfigSchema.parse(
    mergePartialUpdate({
      schema: RetentionConfigSchema,
      current: current ?? {},
      update,
    }),
  );
}

/**
 * A retention write on one assignment: a value is an override (the setting
 * stops inheriting), `null` returns it to the check's default (it inherits
 * again and takes the default's effective value).
 */
export function resolveRetentionWrite({
  existing,
  retentionConfig,
  defaults,
}: {
  existing: StoredAssignment;
  retentionConfig: RetentionConfig | null;
  defaults: AssignmentDefaults | undefined;
}): StoredAssignment {
  const others = existing.inheritedFields.filter((field) => field !== "retention");
  if (retentionConfig) {
    return {
      values: { ...existing.values, retentionConfig },
      inheritedFields: others,
    };
  }
  const inheritedFields = INHERITABLE_ASSIGNMENT_FIELDS.filter(
    (field) => field === "retention" || others.includes(field),
  );
  return {
    values: {
      ...existing.values,
      retentionConfig: valuesFromDefaults(defaults).retentionConfig,
    },
    inheritedFields,
  };
}

/** One assignment row a defaults change rewrites. */
export interface PropagationRewrite {
  systemId: string;
  enabled: boolean;
  values: AssignmentValues;
  /** The inherited settings whose effective value changed. */
  changedFields: InheritableAssignmentField[];
}

const FIELD_KEYS: Record<InheritableAssignmentField, ReadonlyArray<keyof AssignmentValues>> = {
  thresholds: ["stateThresholds"],
  recovery: ["recoverySeconds"],
  locations: ["includeLocal", "satelliteIds"],
  environments: ["environmentIds"],
  notifications: ["notificationPolicy"],
  retention: ["retentionConfig"],
};

/** The settings whose values differ between two value sets. */
export function changedAssignmentFields({
  before,
  after,
}: {
  before: AssignmentValues;
  after: AssignmentValues;
}): InheritableAssignmentField[] {
  return INHERITABLE_ASSIGNMENT_FIELDS.filter((field) =>
    FIELD_KEYS[field].some((key) => !isDeepStrictEqual(before[key], after[key])),
  );
}

/**
 * Which assignments a change of the check's defaults rewrites: every row that
 * inherits a setting whose effective value is now different. Overridden
 * settings are never touched, and a row whose inherited values already match
 * (nothing changed for it) is left alone, so its side effects (rescheduling,
 * satellite resync, status recompute) do not run for nothing.
 */
export function planDefaultsPropagation({
  previous,
  next,
  assignments,
}: {
  previous: AssignmentDefaults | undefined;
  next: AssignmentDefaults | undefined;
  assignments: ReadonlyArray<StoredAssignment & { systemId: string; enabled: boolean }>;
}): PropagationRewrite[] {
  if (isDeepStrictEqual(valuesFromDefaults(previous), valuesFromDefaults(next))) {
    // Same effective defaults: every write materializes them, so the
    // inheriting rows already hold these values.
    return [];
  }
  const rewrites: PropagationRewrite[] = [];
  for (const assignment of assignments) {
    if (assignment.inheritedFields.length === 0) continue;
    const values = applyInheritedValues({
      current: assignment.values,
      defaults: next,
      inherited: assignment.inheritedFields,
    });
    const changedFields = changedAssignmentFields({
      before: assignment.values,
      after: values,
    });
    if (changedFields.length === 0) continue;
    rewrites.push({
      systemId: assignment.systemId,
      enabled: assignment.enabled,
      values,
      changedFields,
    });
  }
  return rewrites;
}
