import { sloObjectiveFormSchema, type SloObjective } from "@checkstack/slo-common";

/**
 * Pure helpers of the SLO editor. Validation, labels and bounds come from
 * `sloObjectiveForm` (slo-common); these only seed the form and compare it.
 */

/** Values a new objective starts from: a common target plus the form defaults. */
export const NEW_SLO_DEFAULTS: Record<string, unknown> = {
  target: 99.9,
  windowDays: 30,
  ...sloObjectiveFormSchema
    .omit({ systemId: true, healthCheckConfigurationId: true, target: true, windowDays: true })
    .parse({}),
};

/** The form value an opening editor starts from. */
export function sloEditorInitialValue({
  objective,
  initialSystemId,
}: {
  objective?: SloObjective;
  initialSystemId?: string;
}): Record<string, unknown> {
  if (!objective) {
    return {
      ...NEW_SLO_DEFAULTS,
      ...(initialSystemId ? { systemId: initialSystemId } : {}),
    };
  }
  return {
    target: objective.target,
    windowDays: objective.windowDays,
    dependencyExclusion: objective.dependencyExclusion,
    excludedDependencyIds: objective.excludedDependencyIds ?? [],
    excludeMaintenanceWindows: objective.excludeMaintenanceWindows,
    burnRateThresholds: objective.burnRateThresholds,
  };
}

/** Whether the form differs from what it was seeded with (key order ignored). */
export function sloEditorIsDirty({
  value,
  initialValue,
}: {
  value: Record<string, unknown>;
  initialValue: Record<string, unknown>;
}): boolean {
  return stableJson(value) !== stableJson(initialValue);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== "object" || Array.isArray(inner)) return inner;
    return Object.fromEntries(
      Object.entries(inner as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .toSorted(([a], [b]) => a.localeCompare(b)),
    );
  });
}
