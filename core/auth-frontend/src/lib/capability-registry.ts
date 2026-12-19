import type { CapabilityDefinition } from "@checkstack/common";
import type { CapabilityCatalog, CapabilityCatalogEntry } from "@checkstack/auth-common";

/**
 * The served capability catalog as a registry the shared pure helpers
 * (`resolveCapabilityClosure`, `holdsCapability`, ...) accept. The catalog is
 * wire data, so the object-valued `rules` and the `ref` are rebuilt as inert
 * placeholders; the helpers only read `id`, `requires`, `ruleIds` and `level`.
 */
export function catalogToRegistry({
  catalog,
}: {
  catalog: CapabilityCatalog;
}): CapabilityDefinition[] {
  return catalog.groups.flatMap((group) =>
    group.capabilities.map(
      (entry): CapabilityDefinition => ({
        id: entry.id,
        pluginId: entry.pluginId,
        key: entry.key,
        title: entry.title,
        description: entry.description,
        level: entry.level,
        rules: [],
        ruleIds: entry.ruleIds,
        requires: entry.requires,
        publicSafe: entry.publicSafe,
        scopedBy: entry.scopedBy,
        ref: { capabilityId: entry.id },
      }),
    ),
  );
}

/** Every catalog entry by id. */
export function catalogEntryIndex({
  catalog,
}: {
  catalog: CapabilityCatalog;
}): Map<string, CapabilityCatalogEntry> {
  return new Map(
    catalog.groups.flatMap((group) =>
      group.capabilities.map((entry) => [entry.id, entry] as const),
    ),
  );
}

/** Title of a capability id, falling back to the id itself when unknown. */
export function capabilityTitle({
  index,
  id,
}: {
  index: ReadonlyMap<string, CapabilityCatalogEntry>;
  id: string;
}): string {
  return index.get(id)?.title ?? id;
}

/** Plural-aware count: `plural({ count: 2, word: "user" })` -> `2 users`. */
export function plural({
  count,
  word,
  pluralWord = `${word}s`,
}: {
  count: number;
  word: string;
  pluralWord?: string;
}): string {
  return `${count} ${count === 1 ? word : pluralWord}`;
}
