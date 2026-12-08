import type { ResourceResolverRegistry } from "@checkstack/backend-api";
import {
  NavItemKindSchema,
  NavTargetSchema,
  type NavItem,
  type NavItemKind,
} from "@checkstack/navigation-common";
import type { NavItemRow } from "./store";

/**
 * Turn stored rows into API items: drop rows whose `target` no longer parses
 * (a malformed or outdated shape must never break the whole list), then order
 * them - starred by position (then creation), recent newest first - and cap
 * the result at `limit` when given.
 */
export function toNavItems({
  rows,
  kind,
  limit,
}: {
  rows: ReadonlyArray<NavItemRow>;
  kind: NavItemKind;
  limit?: number;
}): NavItem[] {
  const items: NavItem[] = [];
  for (const row of rows) {
    const parsedKind = NavItemKindSchema.safeParse(row.kind);
    const target = NavTargetSchema.safeParse(row.target);
    if (!parsedKind.success || parsedKind.data !== kind || !target.success) {
      continue;
    }
    items.push({
      key: row.key,
      kind: parsedKind.data,
      target: target.data,
      label: row.label,
      position: row.position,
      visitedAt: row.visitedAt,
      createdAt: row.createdAt,
    });
  }
  const sorted =
    kind === "star"
      ? items.toSorted(
          (a, b) =>
            a.position - b.position ||
            a.createdAt.getTime() - b.createdAt.getTime(),
        )
      : items.toSorted(
          (a, b) => b.visitedAt.getTime() - a.visitedAt.getTime(),
        );
  return limit === undefined ? sorted : sorted.slice(0, limit);
}

/**
 * Names resolved per resource type. `undefined` for a type means "no resolver
 * (or it failed)": keep the stored labels. A map means the type IS resolvable:
 * an id missing from it was deleted.
 */
export type ResolvedNames = Map<string, Map<string, string> | undefined>;

/**
 * Apply freshly resolved names: a resource item takes its current name, and a
 * resource whose type is resolvable but whose id was not returned (deleted)
 * is omitted from the result. Page items and items of unresolvable types keep
 * their stored label. The stored rows are never modified here.
 */
export function applyResolvedLabels({
  items,
  resolved,
}: {
  items: ReadonlyArray<NavItem>;
  resolved: ResolvedNames;
}): NavItem[] {
  const result: NavItem[] = [];
  for (const item of items) {
    if (item.target.kind !== "resource") {
      result.push(item);
      continue;
    }
    const names = resolved.get(item.target.resourceType);
    if (names === undefined) {
      result.push(item);
      continue;
    }
    const name = names.get(item.target.resourceId);
    if (name === undefined) continue;
    result.push({ ...item, label: name });
  }
  return result;
}

/**
 * Resolve current names for every resource item: ONE `resolveNames` call per
 * resource type that has a registered resolver. A resolver that throws is
 * treated like a missing resolver (stored labels kept), so one failing plugin
 * cannot hide every starred item.
 */
export async function resolveNavItemNames({
  items,
  registry,
  onError,
}: {
  items: ReadonlyArray<NavItem>;
  registry: Pick<ResourceResolverRegistry, "get">;
  onError?: (props: { resourceType: string; error: unknown }) => void;
}): Promise<ResolvedNames> {
  const idsByType = new Map<string, Set<string>>();
  for (const item of items) {
    if (item.target.kind !== "resource") continue;
    const ids = idsByType.get(item.target.resourceType) ?? new Set<string>();
    ids.add(item.target.resourceId);
    idsByType.set(item.target.resourceType, ids);
  }
  const resolved: ResolvedNames = new Map();
  await Promise.all(
    [...idsByType].map(async ([resourceType, ids]) => {
      const resolver = registry.get(resourceType);
      if (!resolver) {
        resolved.set(resourceType, undefined);
        return;
      }
      try {
        resolved.set(resourceType, await resolver.resolveNames([...ids]));
      } catch (error) {
        onError?.({ resourceType, error });
        resolved.set(resourceType, undefined);
      }
    }),
  );
  return resolved;
}

/** {@link resolveNavItemNames} + {@link applyResolvedLabels}. */
export async function refreshNavItemLabels({
  items,
  registry,
  onError,
}: {
  items: ReadonlyArray<NavItem>;
  registry: Pick<ResourceResolverRegistry, "get">;
  onError?: (props: { resourceType: string; error: unknown }) => void;
}): Promise<NavItem[]> {
  const resolved = await resolveNavItemNames({ items, registry, onError });
  return applyResolvedLabels({ items, resolved });
}
