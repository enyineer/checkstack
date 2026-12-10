/**
 * The caller's READ SCOPE over one resource type: which object ids of that type
 * they may read, expressed so an owning plugin can push it into a database
 * query (`instanceAccess: { by: "listFilter" }`).
 *
 * - `all`: every object except the listed ones. The caller holds the global rule;
 *   `except` are the team-private objects they have no team grant on.
 * - `ids`: only these objects. The caller has no global rule; the ids come from
 *   their team grants (direct or inherited through a parent system).
 *
 * Pure data, no I/O: the platform resolves it once per request (auth's
 * `resolveReadScope`), a handler applies it with `readScopeSql` (backend-api) or
 * the in-memory helpers below.
 */
export type ReadScope =
  | { readonly kind: "all"; readonly except: readonly string[] }
  | { readonly kind: "ids"; readonly ids: readonly string[] };

/** A scope that admits every object (service callers, trusted code). */
export const UNRESTRICTED_READ_SCOPE: ReadScope = { kind: "all", except: [] };

/** A scope that admits nothing. */
export const EMPTY_READ_SCOPE: ReadScope = { kind: "ids", ids: [] };

/** Whether one object id is inside the scope. */
export function readScopeAllows({
  scope,
  id,
}: {
  scope: ReadScope;
  id: string;
}): boolean {
  return scope.kind === "all"
    ? !scope.except.includes(id)
    : scope.ids.includes(id);
}

/** The subset of `ids` inside the scope, in input order. */
export function filterIdsByReadScope({
  scope,
  ids,
}: {
  scope: ReadScope;
  ids: readonly string[];
}): string[] {
  if (scope.kind === "all") {
    if (scope.except.length === 0) return [...ids];
    const except = new Set(scope.except);
    return ids.filter((id) => !except.has(id));
  }
  const allowed = new Set(scope.ids);
  return ids.filter((id) => allowed.has(id));
}

/** True when the scope admits nothing at all. */
export function isEmptyReadScope({ scope }: { scope: ReadScope }): boolean {
  return scope.kind === "ids" && scope.ids.length === 0;
}

/** True when the scope admits every object. */
export function isUnrestrictedReadScope({
  scope,
}: {
  scope: ReadScope;
}): boolean {
  return scope.kind === "all" && scope.except.length === 0;
}
