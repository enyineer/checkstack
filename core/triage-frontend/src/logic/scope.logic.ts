import { TriageScopeSchema, type TriageScope } from "@checkstack/triage-common";

/** `?scope=starred|teams|all` selects Home's scope. */
export const SCOPE_PARAM = "scope";

/** localStorage key of the user's last chosen scope (per browser). */
export const SCOPE_STORAGE_KEY = "checkstack.home.scope";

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
 * The scope to request: the URL's, else the stored choice, else undefined
 * (the server's default: My teams when the user's teams own systems, else All).
 */
export function requestedScope({
  urlValue,
  storedValue,
}: {
  urlValue: string | null | undefined;
  storedValue: string | null | undefined;
}): TriageScope | undefined {
  return (
    parseScope({ value: urlValue }) ?? parseScope({ value: storedValue })
  );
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
