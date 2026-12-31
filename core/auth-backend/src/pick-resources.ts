/**
 * Authorization and paging for `pickResources` (handler-enforced; see the
 * contract's `accessNote`). The behavioral tests in `pick-resources.test.ts`
 * pin every outcome below per principal kind.
 *
 * Scope at an action (`read`, `operate` or `manage`):
 * - a service sees every resource;
 * - a user or application sees what its global rule covers (except private
 *   resources it holds no team role on) plus what its teams hold a role on;
 * - anyone else (anonymous) sees nothing.
 */

export type PickAction = "read" | "operate" | "manage";

/** The caller as the picker sees it. */
export type PickPrincipal =
  | { kind: "service" }
  | { kind: "anonymous" }
  | {
      kind: "member";
      /** Holds the type's global rule for the action. */
      hasGlobalRule: boolean;
      teamIds: readonly string[];
    };

/** What the caller may pick: everything except some ids, or exactly some ids. */
export type PickScope =
  | { kind: "all"; except: ReadonlySet<string> }
  | { kind: "ids"; ids: ReadonlySet<string> };

/** The qualified global rule that grants `action` on `resourceType`. */
export function pickRuleId({
  resourceType,
  action,
  readAccessRuleId,
}: {
  resourceType: string;
  action: PickAction;
  readAccessRuleId: string | undefined;
}): string {
  return action === "read" ? (readAccessRuleId ?? `${resourceType}.read`) : `${resourceType}.${action}`;
}

/**
 * Resolve the caller's scope. `readScope` is the relation-tuple store's
 * `resolveReadScope` for a member (team grants + privacy).
 */
export async function resolvePickScope({
  principal,
  readScope,
}: {
  principal: PickPrincipal;
  readScope: (args: {
    hasGlobalAccess: boolean;
    userTeamIds: string[];
  }) => Promise<{ kind: "all"; except: readonly string[] } | { kind: "ids"; ids: readonly string[] }>;
}): Promise<PickScope> {
  switch (principal.kind) {
    case "service": {
      return { kind: "all", except: new Set() };
    }
    case "anonymous": {
      return { kind: "ids", ids: new Set() };
    }
    case "member": {
      if (!principal.hasGlobalRule && principal.teamIds.length === 0) {
        return { kind: "ids", ids: new Set() };
      }
      const scope = await readScope({
        hasGlobalAccess: principal.hasGlobalRule,
        userTeamIds: [...principal.teamIds],
      });
      return scope.kind === "all"
        ? { kind: "all", except: new Set(scope.except) }
        : { kind: "ids", ids: new Set(scope.ids) };
    }
  }
}

/** Whether the scope covers one id. */
export function inPickScope({ scope, id }: { scope: PickScope; id: string }): boolean {
  return scope.kind === "all" ? !scope.except.has(id) : scope.ids.has(id);
}

/**
 * The scope without ids the form already rules out (the edited object itself,
 * resources it already links). Applied BEFORE paging, so a page never comes
 * back short because the form hides some of its rows.
 */
export function excludeFromPickScope({
  scope,
  excludeIds,
}: {
  scope: PickScope;
  excludeIds: readonly string[];
}): PickScope {
  if (excludeIds.length === 0) return scope;
  if (scope.kind === "all") {
    return { kind: "all", except: new Set([...scope.except, ...excludeIds]) };
  }
  const excluded = new Set(excludeIds);
  return { kind: "ids", ids: new Set([...scope.ids].filter((id) => !excluded.has(id))) };
}

/**
 * The scope narrowed to the ids linked to the form's parent (e.g. the health
 * checks assigned to the picked system). Applied BEFORE paging, like
 * {@link excludeFromPickScope}; the caller's access still bounds the result.
 */
export function restrictPickScope({
  scope,
  linkedIds,
}: {
  scope: PickScope;
  linkedIds: ReadonlySet<string>;
}): PickScope {
  return {
    kind: "ids",
    ids: new Set([...linkedIds].filter((id) => inPickScope({ scope, id }))),
  };
}

/**
 * The child ids linked to any of the parents, or none when the type has no
 * inheritance edge (it has no parent to search within).
 */
export async function linkedChildIds({
  parentIds,
  childrenOf,
}: {
  parentIds: readonly string[];
  childrenOf: ((args: { parentIds: string[] }) => Promise<Map<string, string[]>>) | undefined;
}): Promise<Set<string>> {
  if (!childrenOf || parentIds.length === 0) return new Set();
  const children = await childrenOf({ parentIds: [...new Set(parentIds)] });
  return new Set([...children.values()].flat());
}

/**
 * The most matches fetched from a resolver for an "all" scope: far more than an
 * instance holds, so a list is complete. It only bounds the memory of one call.
 */
export const PICK_FETCH_CAP = 100_000;

interface Resource {
  id: string;
  name: string;
}

function byName(a: Resource, b: Resource): number {
  return (
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) ||
    // Equal names keep their place on every page.
    (a.id < b.id ? -1 : 1)
  );
}

/**
 * One page of pickable resources. Every page is cut from the same complete,
 * sorted list: a resolver's search promises no order, so a page of a limited
 * search would skip some resources and repeat others. For an "all" scope that is
 * every match (id and name only); for an "ids" scope only the scoped ids are
 * resolved, then matched by name. Either way the filter runs BEFORE paging, so a
 * page never comes back short because of hidden rows.
 */
export async function pickPage({
  scope,
  query,
  limit,
  offset,
  search,
  resolveNames,
}: {
  scope: PickScope;
  query: string;
  limit: number;
  offset: number;
  search: (args: { query: string; limit: number }) => Promise<Resource[]>;
  resolveNames: (ids: string[]) => Promise<Map<string, string>>;
}): Promise<{ items: Resource[]; hasMore: boolean }> {
  let matches: Resource[];
  if (scope.kind === "all") {
    const found = await search({ query, limit: PICK_FETCH_CAP });
    matches = found.filter((item) => !scope.except.has(item.id)).toSorted(byName);
  } else {
    if (scope.ids.size === 0) return { items: [], hasMore: false };
    const names = await resolveNames([...scope.ids]);
    const needle = query.trim().toLowerCase();
    matches = [...names]
      .map(([id, name]) => ({ id, name }))
      .filter((item) => needle === "" || item.name.toLowerCase().includes(needle))
      .toSorted(byName);
  }
  return {
    items: matches.slice(offset, offset + limit),
    hasMore: matches.length > offset + limit,
  };
}

/**
 * The selected ids for display. A selection outside the pick scope stays
 * (flagged inaccessible); its name is only returned when the caller may READ
 * it, so the picker never leaks the name of a resource the caller cannot see.
 */
export function describeSelected({
  ids,
  pickScope,
  readScope,
  names,
}: {
  ids: readonly string[];
  pickScope: PickScope;
  readScope: PickScope;
  names: ReadonlyMap<string, string>;
}): Array<{ id: string; name: string | null; accessible: boolean }> {
  return [...new Set(ids)].map((id) => {
    const readable = inPickScope({ scope: readScope, id });
    return {
      id,
      name: readable ? (names.get(id) ?? null) : null,
      accessible: inPickScope({ scope: pickScope, id }) && names.has(id),
    };
  });
}
