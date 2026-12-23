import {
  TRIAGE_ALL_SCOPE,
  type TriageScope,
  type TriageScopeInfo,
  type TriageScopeOption,
} from "@checkstack/triage-common";

/** `?scope=<id>` selects Home's scope (a contributed id, or `all`). */
export const SCOPE_PARAM = "scope";

/**
 * Options of the scope switch: the scopes the server says this instance can
 * resolve for the caller (`availableScopes`, already in the contributors'
 * order), always including the scope currently shown. Labels come from the
 * contributing plugins; the frontend names no scope.
 */
export function scopeOptions({
  availableScopes,
  current,
}: {
  availableScopes: readonly TriageScopeOption[] | undefined;
  current: TriageScope | undefined;
}): { value: TriageScope; label: string }[] {
  const options = (availableScopes ?? []).map((option) => ({
    value: option.id,
    label: option.label,
  }));
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: current });
  }
  return options;
}

/** " in My teams" / " in Starred" / "" (All needs no qualifier). */
export function scopeSuffix({
  scope,
}: {
  scope: Pick<TriageScopeInfo, "id" | "label">;
}): string {
  return scope.id === TRIAGE_ALL_SCOPE ? "" : ` in ${scope.label}`;
}

/**
 * Why a scope shows nothing at all (no problems AND no healthy systems), in the
 * words of the scope's own provider (an unstarred Starred, a teamless My
 * teams). `null` when the scope is not empty or the count is unknown.
 */
export function emptyScopeText({
  scope,
  healthyCount,
}: {
  scope: Pick<TriageScopeInfo, "emptyText">;
  /** `null` when unknown: then nothing is claimed. */
  healthyCount: number | null;
}): string | null {
  if (healthyCount !== 0) return null;
  // Nothing to watch at all: never an all-clear headline (UX critic M2).
  return (
    scope.emptyText ?? "No systems yet. Create a system to start monitoring it."
  );
}
