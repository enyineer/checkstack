import { requiredMessage } from "@checkstack/common";
import {
  duplicateScopeCellIndexes,
  type Dependency,
  type ImpactType,
  DependencyCycleErrorDataSchema,
} from "@checkstack/dependency-common";

/**
 * A scope cell: which slice of the target this edge watches, at what severity.
 * `null` on either axis means "any" (any check / any environment).
 */
export interface ScopeCell {
  healthCheckId: string | null;
  environmentId: string | null;
  overrideImpactType: ImpactType;
}

/** What the form of an existing dependency edits. */
export interface EdgeFields {
  impactType: ImpactType;
  transitive: boolean;
  healthCheckRules: ScopeCell[];
}

/** The stored values of a dependency, as its form edits them. */
export function storedEdgeFields({ dependency }: { dependency: Dependency }): EdgeFields {
  return {
    impactType: dependency.impactType,
    transitive: dependency.transitive,
    healthCheckRules:
      dependency.healthCheckRules?.map(({ healthCheckId, environmentId, overrideImpactType }) => ({
        healthCheckId,
        environmentId,
        overrideImpactType,
      })) ?? [],
  };
}

/** Whether the form differs from what is stored, so there is something to save. */
export function edgeFormChanged({ dependency, form }: { dependency: Dependency; form: EdgeFields }): boolean {
  const stored = storedEdgeFields({ dependency });
  return (
    form.impactType !== stored.impactType ||
    form.transitive !== stored.transitive ||
    JSON.stringify(form.healthCheckRules.map((r) => [r.healthCheckId, r.environmentId, r.overrideImpactType])) !==
      JSON.stringify(stored.healthCheckRules.map((r) => [r.healthCheckId, r.environmentId, r.overrideImpactType]))
  );
}

/** Sentinel option value for "any" in a scope row (Select items need a value). */
export const ANY_SCOPE = "__any__";

/** The Select value of one scope axis. */
export function scopeAxisValue({ id }: { id: string | null }): string {
  return id ?? ANY_SCOPE;
}

/** The stored id of one scope axis picked in a Select. */
export function scopeAxisId({ value }: { value: string }): string | null {
  return value === ANY_SCOPE ? null : value;
}

/**
 * Inline errors per scope row: two rows on the same (check, environment)
 * slice contradict each other (which severity wins?), so the later one is
 * flagged. Keyed by row index; an empty map means the rows are valid.
 */
export function scopeCellErrors({
  cells,
}: {
  cells: readonly ScopeCell[];
}): ReadonlyMap<number, string> {
  // The same rule the contract (and so the AI dry run) enforces.
  return new Map(
    duplicateScopeCellIndexes(cells).map((index) => [
      index,
      "Another rule already covers this check and environment. Remove one or change it.",
    ]),
  );
}

/** Inline errors of the "add dependency" form, revealed on Create. */
export function newDependencyErrors({
  targetSystemId,
  cells,
}: {
  targetSystemId: string | undefined;
  cells: readonly ScopeCell[];
}): { target?: string; scope?: string } {
  return {
    ...(targetSystemId
      ? {}
      : { target: requiredMessage({ field: "the system this one depends on", verb: "choose" }) }),
    ...(scopeCellErrors({ cells }).size > 0
      ? { scope: "Two rules cover the same check. Change or remove one." }
      : {}),
  };
}

/**
 * The create error to show for the current draft. A rejection (a cycle, a
 * duplicate edge) is about the upstream it was submitted with, so it is shown
 * only while that upstream is still picked: choosing another system clears a
 * stale "circular dependency" panel instead of blaming the new choice.
 */
export function createErrorForDraft<E>({
  error,
  submittedTargetId,
  currentTargetId,
}: {
  error: E | null | undefined;
  submittedTargetId: string | undefined;
  currentTargetId: string | undefined;
}): E | undefined {
  if (!error) return undefined;
  return submittedTargetId === currentTargetId ? error : undefined;
}

/** What a dependency is used for, as its author noted it. */
export function usedForText({
  label,
}: {
  label: string | null | undefined;
}): string | undefined {
  const note = label?.trim();
  return note ? `Used for: ${note}` : undefined;
}

/** Whether a dependency watches every check of the other system. */
export function whichChecksText({ count }: { count: number }): string | undefined {
  return count === 0 ? undefined : "Only some checks count";
}

/**
 * The systems of the circle a rejected dependency would close, in order and
 * with the first one repeated at the end. Empty for any other error.
 */
export function cycleSystemIds({ error }: { error: Error }): string[] {
  const data = DependencyCycleErrorDataSchema.safeParse(
    "data" in error ? error.data : undefined,
  );
  return data.success ? data.data.systemIds : [];
}
