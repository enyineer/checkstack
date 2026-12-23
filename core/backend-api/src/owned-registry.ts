import { pluginError } from "@checkstack/common";
import { assertQualifiedBy, qualifyId } from "@checkstack/common";

/**
 * How a registry derives the id it stores and serves for a contribution:
 *
 * - `"prefix"`: the contributor passes its LOCAL id and the registry stores
 *   `<pluginId>.<localId>`. Nothing to spoof; the contributor never types the
 *   plugin id.
 * - `"verify"`: the contributor passes an id that is ALREADY qualified (it is
 *   referenced from the contributor's own `*-common`), and the registry checks
 *   the prefix is the contributing plugin's id (or a declared alias namespace).
 * - `"legacy"`: `"verify"` for a registry whose built-in ids were persisted
 *   without a prefix before the qualified-id rule (`"memory"`, `"bullmq"`). A
 *   plugin that ships with the platform keeps its bare ids; every other plugin
 *   must qualify them, so a bare id can never be taken by one.
 * - `"global"`: the id is not a plugin's own name (a URL, a slot, a word of the
 *   platform's vocabulary), so it is stored as given. `notNamespaced` says why.
 */
export type OwnedRegistryIdMode = "prefix" | "verify" | "legacy" | "global";

/** One registered definition and who contributed it. */
export interface OwnedRegistryEntry<TDefinition> {
  /** The stored/served id (qualified for `"prefix"` and `"verify"`). */
  id: string;
  /** The id the contributor passed. */
  localId: string;
  definition: TDefinition;
  /** The METADATA id of the contributing plugin. */
  ownerPluginId: string;
}

export interface OwnedRegistry<TDefinition> {
  /** The registry's name, used in error messages and the roster (`"healthcheck.strategy"`). */
  readonly name: string;
  readonly idMode: OwnedRegistryIdMode;
  /**
   * Register a definition for `owner`. Throws, naming both plugins, when the id
   * is already registered, and (`"verify"`) when the id is not in the owner's
   * namespace. Returns the stored entry.
   */
  register(args: {
    /** `firstParty` as the host decided it; read by the `"legacy"` mode. */
    owner: { pluginId: string; firstParty?: boolean };
    definition: TDefinition;
    /** `"verify"` only: extra namespaces the owner may use (ids that predate it). */
    allowedNamespaces?: readonly string[];
  }): OwnedRegistryEntry<TDefinition>;
  has(id: string): boolean;
  get(id: string): TDefinition | undefined;
  getEntry(id: string): OwnedRegistryEntry<TDefinition> | undefined;
  /** Every definition, in registration order. */
  list(): TDefinition[];
  entries(): OwnedRegistryEntry<TDefinition>[];
  ids(): string[];
  /** The entries one plugin contributed. */
  entriesOf(args: { pluginId: string }): OwnedRegistryEntry<TDefinition>[];
  /** Remove ONE entry by its stored id; true when it existed. */
  unregister(args: {
    id: string;
    /**
     * The entry `register` returned. When given, only THAT entry is removed: a
     * handle kept from before an upgrade must not withdraw what the new version
     * registered under the same id.
     */
    entry?: OwnedRegistryEntry<TDefinition>;
  }): boolean;
  /** Remove everything a plugin contributed (uninstall); returns the removed ids. */
  unregisterByOwner(args: { pluginId: string }): string[];
  readonly size: number;
}

export type CreateOwnedRegistryOptions<TDefinition> =
  CommonRegistryOptions<TDefinition> &
    (
      | { idMode: "prefix" | "verify" | "legacy" }
      | {
          idMode: "global";
          /** Why an id here is not the name of something a plugin owns. */
          notNamespaced: string;
        }
    );

interface CommonRegistryOptions<TDefinition> {
  name: string;
  /** The id of a definition. Defaults to `definition.id`. */
  idOf?: (definition: TDefinition) => string;
  /**
   * Runs before the entry is stored (bounds audits, schema checks). A throw
   * rejects the contribution and is attributed to the contributing plugin.
   */
  validate?: (args: {
    definition: TDefinition;
    id: string;
    owner: { pluginId: string };
  }) => void;
  /** Runs after an entry is removed by uninstall (close pools, drop caches). */
  onRemoved?: (entry: OwnedRegistryEntry<TDefinition>) => void;
}

const ROSTER_KEY = Symbol.for("checkstack.ownedRegistryRoster");

interface RosterMember {
  readonly name: string;
  unregisterByOwner(args: { pluginId: string }): string[];
}

function roster(): Set<WeakRef<RosterMember>> {
  const holder = globalThis as unknown as Record<
    symbol,
    Set<WeakRef<RosterMember>> | undefined
  >;
  let set = holder[ROSTER_KEY];
  if (!set) {
    set = new Set();
    holder[ROSTER_KEY] = set;
  }
  return set;
}

/**
 * Create an owner-tracking registry: the ONE implementation behind every
 * "plugins contribute definitions, the platform looks them up by id" registry.
 *
 * It gives every registry the same four guarantees, so no registry reimplements
 * (or forgets) them:
 *
 * 1. ids are plugin-qualified (or verified to be), see {@link OwnedRegistryIdMode};
 * 2. a duplicate id THROWS, naming both contributing plugins (never a silent
 *    overwrite, never "warn and keep the first");
 * 3. every entry remembers its owner, and `unregisterByOwner` removes a
 *    plugin's contributions on uninstall;
 * 4. the registry joins the process roster, so the plugin manager's uninstall
 *    path calls `unregisterByOwner` on EVERY registry without per-registry wiring
 *    (see {@link unregisterAllRegistriesByOwner}).
 *
 * The roster is per process and holds weak references, so a dropped registry
 * leaves it. It is pod-local bookkeeping, never a source of truth: the entries
 * themselves are rebuilt from plugin code on every boot.
 */
export function createOwnedRegistry<TDefinition>(
  options: CreateOwnedRegistryOptions<TDefinition>,
): OwnedRegistry<TDefinition> {
  const {
    name,
    idMode,
    idOf = (definition: TDefinition) => (definition as { id: string }).id,
    validate,
    onRemoved,
  } = options;

  const store = new Map<string, OwnedRegistryEntry<TDefinition>>();

  const registry: OwnedRegistry<TDefinition> = {
    name,
    idMode,
    register({ owner, definition, allowedNamespaces }) {
      const localId = idOf(definition);
      if (typeof localId !== "string" || localId.length === 0) {
        throw pluginError({ code: "CSP304", message: `${name}: plugin '${owner.pluginId}' registered a definition without an id.` });
      }
      let id: string;
      switch (idMode) {
        case "prefix": {
          id = qualifyId({ pluginId: owner.pluginId, localId });
          break;
        }
        case "verify": {
          assertQualifiedBy({
            id: localId,
            pluginId: owner.pluginId,
            kind: name,
            allowedNamespaces,
          });
          id = localId;
          break;
        }
        case "legacy": {
          // Unknown counts as third-party: the host sets the flag.
          if (owner.firstParty !== true) {
            assertQualifiedBy({ id: localId, pluginId: owner.pluginId, kind: name });
          }
          id = localId;
          break;
        }
        case "global": {
          id = localId;
          break;
        }
      }
      const existing = store.get(id);
      if (existing) {
        throw pluginError({ code: "CSP303", message: existing.ownerPluginId === owner.pluginId
            ? `Duplicate ${name} "${id}": plugin '${owner.pluginId}' registered it twice.`
            : `Duplicate ${name} "${id}": plugin '${existing.ownerPluginId}' already registered it, ` +
                `so plugin '${owner.pluginId}' cannot register it too.` });
      }
      validate?.({ definition, id, owner });
      const entry: OwnedRegistryEntry<TDefinition> = {
        id,
        localId,
        definition,
        ownerPluginId: owner.pluginId,
      };
      store.set(id, entry);
      return entry;
    },
    has: (id) => store.has(id),
    get: (id) => store.get(id)?.definition,
    getEntry: (id) => store.get(id),
    list: () => [...store.values()].map((entry) => entry.definition),
    entries: () => [...store.values()],
    ids: () => [...store.keys()],
    entriesOf: ({ pluginId }) =>
      [...store.values()].filter((entry) => entry.ownerPluginId === pluginId),
    unregister({ id, entry: expected }) {
      const entry = store.get(id);
      if (!entry || (expected !== undefined && entry !== expected)) return false;
      store.delete(id);
      onRemoved?.(entry);
      return true;
    },
    unregisterByOwner({ pluginId }) {
      const removed: string[] = [];
      for (const [id, entry] of store) {
        if (entry.ownerPluginId !== pluginId) continue;
        store.delete(id);
        removed.push(id);
        onRemoved?.(entry);
      }
      return removed;
    },
    get size() {
      return store.size;
    },
  };

  roster().add(new WeakRef(registry));
  return registry;
}

/** One item of an {@link OwnedList} and who contributed it. */
export interface OwnedListItem<TItem> {
  item: TItem;
  /** The METADATA id of the contributing plugin. */
  ownerPluginId: string;
}

/**
 * A contribution list with NO id of its own (a subscriber, a sink, a tap, a
 * readiness check): the same owner tracking as {@link OwnedRegistry} (a
 * plugin's items leave on uninstall, the list joins the roster) without id
 * checks. Prefer an id-keyed {@link createOwnedRegistry} whenever the items can
 * be addressed; use a list only when an id would be meaningless.
 */
export interface OwnedList<TItem> {
  readonly name: string;
  add(args: { owner: { pluginId: string }; item: TItem }): void;
  /** Every item, in registration order. */
  list(): TItem[];
  items(): OwnedListItem<TItem>[];
  itemsOf(args: { pluginId: string }): TItem[];
  /** Remove everything a plugin contributed; returns how many items left. */
  removeByOwner(args: { pluginId: string }): number;
  readonly size: number;
}

export function createOwnedList<TItem>({
  name,
  onRemoved,
}: {
  name: string;
  /** Runs for each removed item (unsubscribe, close). */
  onRemoved?: (entry: OwnedListItem<TItem>) => void;
}): OwnedList<TItem> {
  let store: OwnedListItem<TItem>[] = [];
  const list: OwnedList<TItem> & RosterMember = {
    name,
    add({ owner, item }) {
      store.push({ item, ownerPluginId: owner.pluginId });
    },
    list: () => store.map((entry) => entry.item),
    items: () => [...store],
    itemsOf: ({ pluginId }) =>
      store
        .filter((entry) => entry.ownerPluginId === pluginId)
        .map((entry) => entry.item),
    removeByOwner({ pluginId }) {
      const removed = store.filter((entry) => entry.ownerPluginId === pluginId);
      store = store.filter((entry) => entry.ownerPluginId !== pluginId);
      for (const entry of removed) onRemoved?.(entry);
      return removed.length;
    },
    unregisterByOwner({ pluginId }) {
      const count = list.removeByOwner({ pluginId });
      return count === 0 ? [] : [`${count} item(s)`];
    },
    get size() {
      return store.length;
    },
  };
  roster().add(new WeakRef(list));
  return list;
}

/**
 * Remove everything `pluginId` contributed from every registry created with
 * {@link createOwnedRegistry} or {@link createOwnedList} in this process. The plugin manager calls it when
 * a plugin is uninstalled. Returns what was removed, per registry, for logging.
 */
export function unregisterAllRegistriesByOwner({
  pluginId,
}: {
  pluginId: string;
}): Array<{ registry: string; ids: string[] }> {
  const removed: Array<{ registry: string; ids: string[] }> = [];
  const members = roster();
  for (const ref of members) {
    const member = ref.deref();
    if (!member) {
      members.delete(ref);
      continue;
    }
    const ids = member.unregisterByOwner({ pluginId });
    if (ids.length > 0) removed.push({ registry: member.name, ids });
  }
  return removed;
}

/** The names of every live owner-tracking registry (for the uninstall guard test). */
export function listOwnedRegistryNames(): string[] {
  const names: string[] = [];
  for (const ref of roster()) {
    const member = ref.deref();
    if (member) names.push(member.name);
  }
  return names.toSorted();
}
