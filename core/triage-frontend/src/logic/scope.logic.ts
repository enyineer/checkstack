import { TriageScopeSchema, type TriageScope } from "@checkstack/triage-common";

/** `?scope=starred|teams|all` selects Home's scope. */
export const SCOPE_PARAM = "scope";

/** Display order of the scope switch (PLAN.md M8). */
export const SCOPE_ORDER: readonly TriageScope[] = ["starred", "teams", "all"];

export const SCOPE_LABEL: Readonly<Record<TriageScope, string>> = {
  starred: "Starred",
  teams: "My teams",
  all: "All",
};

/** A scope from an untrusted string (URL, storage), or undefined. */
export function parseScope({
  value,
}: {
  value: string | null | undefined;
}): TriageScope | undefined {
  const parsed = TriageScopeSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Options of the scope switch, in {@link SCOPE_ORDER}: the scopes this
 * instance can resolve (`availableScopes` from the server; all three while it
 * is unknown), always including the scope currently shown.
 */
export function scopeOptions({
  availableScopes,
  current,
}: {
  availableScopes: readonly TriageScope[] | undefined;
  current: TriageScope | undefined;
}): { value: TriageScope; label: string }[] {
  const available = new Set<TriageScope>(availableScopes ?? SCOPE_ORDER);
  if (current) available.add(current);
  return SCOPE_ORDER.filter((scope) => available.has(scope)).map((scope) => ({
    value: scope,
    label: SCOPE_LABEL[scope],
  }));
}

/** " in My teams" / " in Starred" / "" (All needs no qualifier). */
export function scopeSuffix({ scope }: { scope: TriageScope }): string {
  return scope === "all" ? "" : ` in ${SCOPE_LABEL[scope]}`;
}

/**
 * Why a personal scope shows nothing at all (no problems AND no healthy
 * systems): the user has not starred anything, or is in no team that owns or
 * edits a system. `null` when the scope is not empty or is All.
 */
export function emptyScopeText({
  scope,
  healthyCount,
}: {
  scope: TriageScope;
  /** `null` when unknown: then nothing is claimed. */
  healthyCount: number | null;
}): string | null {
  if (healthyCount !== 0) return null;
  if (scope === "starred") {
    return "You have not starred any systems yet. Star a system from its page to follow it here.";
  }
  if (scope === "teams") {
    return "None of your teams owns or edits a system yet, so My teams is empty.";
  }
  return null;
}
