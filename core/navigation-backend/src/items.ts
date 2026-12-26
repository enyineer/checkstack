import { type ResourceResolverRegistry } from "@checkstack/backend-api/host";
import type {
  ResourceResolver,
} from "@checkstack/backend-api";
import {
  NavItemKindSchema,
  NavTargetSchema,
  type NavItem,
  type NavItemKind,
} from "@checkstack/navigation-common";
import type { NavItemRow } from "./store";
import { resourceNamesOf } from "@checkstack/backend-api";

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

/** The read-access verdict and names resolved for one resource type. */
export interface ResolvedType {
  /** Ids of this type the caller may read (the only ones shown or resolved). */
  readable: ReadonlySet<string>;
  /**
   * Current names of the readable ids. `undefined` means the resolver failed:
   * keep the stored labels of the readable ids. An id missing from a map was
   * deleted.
   */
  names: Map<string, string> | undefined;
}

/**
 * Resolution result per resource type. A type that is ABSENT (no registered
 * resolver) cannot be access-checked, so its items are never shown.
 */
export type ResolvedNames = Map<string, ResolvedType>;

/**
 * Apply the resolution: a resource item is shown ONLY when the caller may read
 * it (an unreadable resource would otherwise leak its stored name); it then
 * takes its current name, and one whose id was not returned (deleted) is
 * omitted. A resolver failure keeps the stored label of a readable item. Page
 * items keep their stored label. The stored rows are never modified here.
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
    const type = resolved.get(item.target.resourceType);
    if (!type?.readable.has(item.target.resourceId)) continue;
    if (type.names === undefined) {
      result.push(item);
      continue;
    }
    const name = type.names.get(item.target.resourceId);
    if (name === undefined) continue;
    result.push({ ...item, label: name });
  }
  return result;
}

/**
 * Which of `ids` of a resource type the caller may read. Must fail closed
 * (return nothing) when it cannot tell.
 */
export type ReadableIdsFn = (props: {
  resourceType: string;
  resolver: ResourceResolver;
  ids: string[];
}) => Promise<string[]>;

/**
 * Resolve readability and current names for every resource item: ONE
 * readability check and ONE `resolveNames` call per resource type that has a
 * registered resolver, and only the readable ids reach the resolver. A
 * resolver that throws keeps the stored labels of the readable items, so one
 * failing plugin cannot hide every starred item.
 */
export async function resolveNavItemNames({
  items,
  registry,
  readableIds,
  onError,
}: {
  items: ReadonlyArray<NavItem>;
  registry: Pick<ResourceResolverRegistry, "get">;
  readableIds: ReadableIdsFn;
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
      if (!resolver) return;
      let readable: string[];
      try {
        readable = await readableIds({
          resourceType,
          resolver,
          ids: [...ids],
        });
      } catch (error) {
        onError?.({ resourceType, error });
        readable = [];
      }
      if (readable.length === 0) {
        resolved.set(resourceType, { readable: new Set(), names: new Map() });
        return;
      }
      try {
        resolved.set(resourceType, {
          readable: new Set(readable),
          names: await resourceNamesOf({ resolver, ids: readable }),
        });
      } catch (error) {
        onError?.({ resourceType, error });
        resolved.set(resourceType, {
          readable: new Set(readable),
          names: undefined,
        });
      }
    }),
  );
  return resolved;
}

/** {@link resolveNavItemNames} + {@link applyResolvedLabels}. */
export async function refreshNavItemLabels({
  items,
  registry,
  readableIds,
  onError,
}: {
  items: ReadonlyArray<NavItem>;
  registry: Pick<ResourceResolverRegistry, "get">;
  readableIds: ReadableIdsFn;
  onError?: (props: { resourceType: string; error: unknown }) => void;
}): Promise<NavItem[]> {
  const resolved = await resolveNavItemNames({
    items,
    registry,
    readableIds,
    onError,
  });
  return applyResolvedLabels({ items, resolved });
}
