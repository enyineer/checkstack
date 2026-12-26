import { pluginError } from "@checkstack/common/host";
import { resolveText, type StoredText, type Text } from "@checkstack/common";
import type { PluginClientFactory } from "./orpc-query";

/**
 * Display names for plugin-defined ids (collector, strategy, problem kind,
 * trigger, ...).
 *
 * A user never sees a raw plugin id. The plugin that OWNS a kind of
 * definition registers a {@link DisplayNameNamespace} for it: the noun for
 * the "Unknown {noun}" case and ONE batch resolver. The platform (this
 * package, `@checkstack/ui`) stays ignorant of every domain, so the dependency
 * direction holds: the owner contributes, the platform consumes.
 *
 * Both `noun` and `resolve` are REQUIRED: a namespace without a noun does not
 * compile.
 */
export interface DisplayNameNamespace {
  /** Stable key of the kind of id ("collector", "problemKind", ...). Unique across plugins. */
  namespace: string;
  /** Lowercase singular noun for "Unknown {noun}" ("collector", "check item"). */
  noun: Text;
  /**
   * Resolve MANY ids with ONE call (never one call per id). Omit ids that no
   * longer exist: the UI then shows "Unknown {noun}". The call runs through
   * the shared batcher, so ids requested by many rows in the same tick arrive
   * together.
   */
  resolve: (args: {
    ids: string[];
    client: PluginClientFactory;
  }) => Promise<Record<string, Text | StoredText>>;
}

const REGISTRY_KEY = "__checkstack_display_name_namespaces__";

type Entry = { def: DisplayNameNamespace; pluginId: string };

/** Process-global (per `globalThis`), like the mention registry: bundled per consumer. */
function registry(): Map<string, Entry> {
  const host = globalThis as Record<string, unknown>;
  const existing = host[REGISTRY_KEY];
  if (existing instanceof Map) return existing as Map<string, Entry>;
  const created = new Map<string, Entry>();
  host[REGISTRY_KEY] = created;
  return created;
}

/** Throw unless `pluginId` may own the namespace. */
export function assertDisplayNameNamespaceFree({
  namespace,
  pluginId,
}: {
  namespace: string;
  pluginId: string;
}): void {
  if (namespace.length === 0) {
    throw pluginError({
      code: "CSP608",
      message: `Plugin "${pluginId}" declares a display-name namespace with an empty name.`,
    });
  }
  const existing = registry().get(namespace);
  if (existing && existing.pluginId !== pluginId) {
    throw pluginError({
      code: "CSP608",
      message: `Display-name namespace "${namespace}" is declared by both plugin "${existing.pluginId}" and plugin "${pluginId}".`,
    });
  }
}

/** Installed by the plugin registry when a plugin that declares `displayNames` registers. */
export function registerDisplayNameNamespace({
  def,
  pluginId,
}: {
  def: DisplayNameNamespace;
  pluginId: string;
}): void {
  assertDisplayNameNamespaceFree({ namespace: def.namespace, pluginId });
  registry().set(def.namespace, { def, pluginId });
}

export function unregisterDisplayNameNamespace({ namespace }: { namespace: string }): void {
  registry().delete(namespace);
}

export function getDisplayNameNamespace({
  namespace,
}: {
  namespace: string;
}): DisplayNameNamespace | undefined {
  return registry().get(namespace)?.def;
}

// ─── Batching ───────────────────────────────────────────────────────────────

/**
 * Coalesces `load(id)` calls made in the same tick into ONE `batch(ids)` call
 * (a minimal dataloader). Identical ids in one batch are asked once.
 */
export function createBatchLoader<V>({
  batch,
}: {
  batch: (ids: string[]) => Promise<Map<string, V>>;
}): { load: (id: string) => Promise<V | undefined> } {
  type Waiter = { resolve: (value: V | undefined) => void; reject: (error: unknown) => void };
  let pending = new Map<string, Waiter[]>();
  let scheduled = false;
  const flush = async () => {
    const current = pending;
    pending = new Map();
    scheduled = false;
    try {
      const found = await batch([...current.keys()]);
      for (const [id, waiters] of current) {
        for (const waiter of waiters) waiter.resolve(found.get(id));
      }
    } catch (error) {
      for (const waiters of current.values()) {
        for (const waiter of waiters) waiter.reject(error);
      }
    }
  };
  return {
    load: (id) =>
      new Promise((resolve, reject) => {
        const waiters = pending.get(id);
        if (waiters) waiters.push({ resolve, reject });
        else pending.set(id, [{ resolve, reject }]);
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(() => void flush());
        }
      }),
  };
}

// ─── Pure resolution order ──────────────────────────────────────────────────

/** What one id resolved to. */
export type DefinitionNameEntry =
  | { status: "loading" }
  | { status: "known"; name: Text | StoredText }
  | { status: "unknown" };

/** One id to name, with the label that was stored when the thing was written (wins over the registry). */
export interface DefinitionNameRequest {
  id: string;
  saved?: Text | StoredText | null;
}

/** The text of an "Unknown {noun}" placeholder ("Unknown collector", "Unknown collector #2"). */
export function unknownDefinitionLabel({
  noun,
  index,
}: {
  noun: string | undefined;
  /** 1-based, only when several distinct ids of the namespace are unknown at once. */
  index?: number;
}): string {
  const base = `Unknown ${noun ?? "item"}`;
  return index === undefined ? base : `${base} #${index}`;
}

export type ResolvedDefinitionName =
  | { loading: true }
  | { loading: false; name: Text | StoredText; known: true }
  | { loading: false; name: string; known: false };

/**
 * Resolution order: the stored (saved) label, then the registry, then
 * "Unknown {noun}" (only for an id that no longer exists). While the registry
 * lookup is still loading it is `loading` (a skeleton), never "Unknown". When
 * several DISTINCT ids of a list are unknown they are numbered in order of
 * first appearance ("Unknown collector #1", "#2"); the same id always gets
 * the same number.
 */
export function resolveDefinitionNames({
  requests,
  entries,
  noun,
}: {
  requests: DefinitionNameRequest[];
  entries: Map<string, DefinitionNameEntry>;
  /** The namespace noun as a string; undefined when no namespace is registered. */
  noun: string | undefined;
}): ResolvedDefinitionName[] {
  const unknownOrder: string[] = [];
  for (const { id, saved } of requests) {
    if (saved) continue;
    if (entries.get(id)?.status === "unknown" && !unknownOrder.includes(id)) unknownOrder.push(id);
  }
  return requests.map(({ id, saved }): ResolvedDefinitionName => {
    if (saved) return { loading: false, known: true, name: saved };
    const entry = entries.get(id) ?? { status: "loading" as const };
    if (entry.status === "loading") return { loading: true };
    if (entry.status === "known") return { loading: false, known: true, name: entry.name };
    return {
      loading: false,
      known: false,
      name: unknownDefinitionLabel({
        noun,
        ...(unknownOrder.length > 1 ? { index: unknownOrder.indexOf(id) + 1 } : {}),
      }),
    };
  });
}

/** The noun of a namespace as a string (undefined when nothing registered it). */
export function namespaceNoun({ namespace }: { namespace: string }): string | undefined {
  const def = getDisplayNameNamespace({ namespace });
  return def ? resolveText(def.noun) : undefined;
}
