import React from "react";
import { useDefinitionNames } from "@checkstack/ui";

/** The plugin id of a qualified resource type ("catalog.system" -> "catalog"). */
export function ownerOfResourceType({ resourceType }: { resourceType: string }): string {
  const dot = resourceType.indexOf(".");
  return dot === -1 ? resourceType : resourceType.slice(0, dot);
}

export interface KindGroup<T> {
  ownerId: string;
  /** The owning plugin's display name. */
  name: string;
  kinds: T[];
}

/**
 * Pure. Group resource kinds by owning plugin; groups are ordered by their
 * resolved name, kinds keep their incoming order.
 */
export function groupKindsByOwner<T extends { resourceType: string }>({
  kinds,
  nameOf,
}: {
  kinds: readonly T[];
  nameOf: (ownerId: string) => string;
}): Array<KindGroup<T>> {
  const byOwner = new Map<string, T[]>();
  for (const kind of kinds) {
    const ownerId = ownerOfResourceType({ resourceType: kind.resourceType });
    byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), kind]);
  }
  return [...byOwner.entries()]
    .map(([ownerId, grouped]) => ({ ownerId, name: nameOf(ownerId), kinds: grouped }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * Resource kinds grouped under the display name of the plugin that owns them
 * (Catalog, Health checks, ...), so a long list of types reads as a few
 * sections instead of one flat run.
 */
export function useKindGroups<T extends { resourceType: string }>({
  kinds,
}: {
  kinds: readonly T[];
}): Array<KindGroup<T>> {
  const ownerIds = React.useMemo(
    () => [...new Set(kinds.map((kind) => ownerOfResourceType({ resourceType: kind.resourceType })))],
    [kinds],
  );
  const names = useDefinitionNames({
    namespace: "plugin",
    items: ownerIds.map((id) => ({ id })),
  });
  return groupKindsByOwner({
    kinds,
    nameOf: (ownerId) => {
      const entry = names[ownerIds.indexOf(ownerId)];
      return entry && !entry.loading ? entry.label : "";
    },
  });
}
