import type { CleanupHandler, HookUnsubscribe } from "@checkstack/backend-api";
import { hasBackendPart } from "@checkstack/common/host";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { isBuiltinPluginId } from "./plugin-identity";
import type { PluginJobs } from "./plugin-jobs";

/**
 * Package name vs plugin id
 * -------------------------
 * A runtime plugin has TWO identities:
 *
 * - the npm PACKAGE name (`@acme/widget-backend`, `@acme/widget`): the key of
 *   the `plugins` row, the artifact, the `node_modules` directory and the
 *   frontend remote;
 * - the METADATA plugin id (`widget`, `BackendPlugin.metadata.pluginId`): the
 *   key of EVERY in-process registry, of the Postgres schema `plugin_<id>`, of
 *   `plugin_configs`, of the queue and hook consumer groups and of the
 *   `<id>.*` access rules.
 *
 * Teardown and data deletion must use the metadata id; only package-level
 * things (the row, artifacts, node_modules, the browser signal) use the name.
 * Only a package with a backend part has a metadata id: a `common` or
 * `frontend` package registers nothing in-process.
 */

/** What finding a package's data needs to know about it. */
export interface PackageRowIdentity {
  name: string;
  type: string;
  metadataPluginId: string | null;
}

/**
 * The metadata plugin ids of the packages being uninstalled, in order and
 * without duplicates. Covers the three layouts:
 *
 * - single-package plugin (`type: "plugin"`): one row, one id;
 * - three-package bundle: only the `backend` row carries an id (`common` and
 *   `frontend` register nothing in-process);
 * - backend-only package: one row, one id.
 *
 * A row whose type has a backend part but no recorded id (it never loaded) is
 * reported in `unresolved` so the caller can warn instead of guessing.
 */
export function metadataPluginIdsForPackages({
  rows,
}: {
  rows: readonly PackageRowIdentity[];
}): { pluginIds: string[]; unresolved: string[] } {
  const pluginIds: string[] = [];
  const unresolved: string[] = [];
  for (const row of rows) {
    if (!hasBackendPart({ type: row.type })) continue;
    if (!row.metadataPluginId) {
      unresolved.push(row.name);
      continue;
    }
    if (!pluginIds.includes(row.metadataPluginId)) {
      pluginIds.push(row.metadataPluginId);
    }
  }
  return { pluginIds, unresolved };
}

/** A schema an uninstall leaves alone, and who owns it. */
export interface KeptSchema {
  schema: string;
  /** The owning package, or `undefined` for a built-in plugin. */
  ownedBy: string | undefined;
}

/**
 * What an uninstall with data deletion removes besides the package rows: the
 * plugin ids whose settings go (keys of `plugin_configs`) and their Postgres
 * schemas. The preview and the delete both use this, so the preview shows
 * exactly what the delete drops.
 *
 * Only data the uninstalled packages OWN is ever named. A built-in plugin owns
 * its id whatever was installed over it, and an id shared with another installed
 * package belongs to whoever stays.
 */
export function uninstallDataTargets({
  rows,
  remaining,
}: {
  /** The packages being uninstalled. */
  rows: readonly (PackageRowIdentity & { dataSchema?: string | null })[];
  /** Every other installed package. */
  remaining: readonly (PackageRowIdentity & { dataSchema?: string | null })[];
}): {
  pluginIds: string[];
  schemasToDrop: string[];
  schemasKept: KeptSchema[];
  /** Whose rows in `plugin_configs` go; data moved aside took its configs along. */
  configOwners: string[];
  /** Packages whose plugin id was never recorded, so their data is unknown. */
  unresolved: string[];
} {
  const { pluginIds, unresolved } = metadataPluginIdsForPackages({ rows });
  const owned: string[] = [];
  const schemasToDrop: string[] = [];
  const schemasKept: KeptSchema[] = [];
  for (const pluginId of pluginIds) {
    const moved = rows.find(
      (row) => row.metadataPluginId === pluginId && row.dataSchema,
    )?.dataSchema;
    const sharesMoved =
      moved && remaining.find((row) => row.dataSchema === moved);
    if (sharesMoved) schemasKept.push({ schema: moved, ownedBy: sharesMoved.name });
    else if (moved) schemasToDrop.push(moved);
    const schema = getPluginSchemaName(pluginId);
    const other = remaining.find((row) => row.metadataPluginId === pluginId);
    if (isBuiltinPluginId({ pluginId })) {
      schemasKept.push({ schema, ownedBy: undefined });
    } else if (other) {
      schemasKept.push({ schema, ownedBy: other.name });
    } else {
      owned.push(pluginId);
      if (!moved) schemasToDrop.push(schema);
    }
  }
  const dropped = new Set(schemasToDrop);
  const aside = rows.flatMap(({ dataSchema }) =>
    dataSchema && dropped.has(dataSchema) ? [dataSchema] : [],
  );
  return {
    pluginIds: owned,
    schemasToDrop,
    schemasKept,
    configOwners: [...new Set([...owned, ...aside])],
    unresolved,
  };
}

/** True when an access rule id belongs to the plugin (`<pluginId>.<rest>`). */
export function isAccessRuleOwnedBy({
  accessRuleId,
  pluginId,
}: {
  accessRuleId: string;
  pluginId: string;
}): boolean {
  return accessRuleId.startsWith(`${pluginId}.`);
}

/**
 * The access rules of a plugin, by the `<pluginId>.` prefix of the rule id.
 * `pluginId` is the METADATA id; a package name never prefixes a rule id.
 */
export function selectPluginAccessRules<T extends { id: string }>({
  accessRules,
  pluginId,
}: {
  accessRules: readonly T[];
  pluginId: string;
}): T[] {
  return accessRules.filter((rule) =>
    isAccessRuleOwnedBy({ accessRuleId: rule.id, pluginId }),
  );
}

/** The in-process registries a plugin registers into, keyed by metadata id. */
export interface PluginTeardownState {
  cleanupHandlers: Map<string, CleanupHandler[]>;
  shutdownHooks: Map<string, unknown[]>;
  hookSubscriptions: Map<string, HookUnsubscribe[]>;
  /** Removes the plugin's HTTP handlers, well-known paths and mounts. */
  removeHttpHandlers: (args: { pluginId: string }) => void;
  /** Removes the services the plugin provides. */
  removeServices: (args: { pluginId: string }) => void;
  pluginMetadataRegistry: Map<string, unknown>;
  pluginPaths?: Map<string, string>;
  /** Started jobs and workers of each plugin. */
  pluginJobs: Map<string, Pick<PluginJobs, "deactivate">>;
  /** Removes the plugin's versioned routers and contracts. */
  removeRouters: (args: { pluginId: string }) => void;
  /** Removes the in-memory access rules and capabilities the plugin registered. */
  removeAccessRules: (args: { pluginId: string }) => void;
  /** Removes the extension points the plugin offers and its contributions. */
  removeExtensionPoints: (args: { pluginId: string }) => void;
  logger: {
    error: (message: string, error?: unknown) => void;
  };
}

/**
 * Tear down everything a plugin registered in this process, keyed by its
 * METADATA id. Memory only: never touches the database (see
 * `PluginManager.deletePluginData`). A failing cleanup handler, unsubscribe or
 * job stop is logged and does not stop the rest.
 */
export async function teardownPluginInProcess({
  pluginId,
  reason,
  state,
}: {
  pluginId: string;
  /** `upgrade`: another version takes over in this process right after. */
  reason: "uninstall" | "upgrade";
  state: PluginTeardownState;
}): Promise<void> {
  const handlers = state.cleanupHandlers.get(pluginId) ?? [];
  for (const handler of handlers.toReversed()) {
    try {
      await handler.run({ reason });
    } catch (error) {
      state.logger.error(
        `Cleanup handler "${handler.name}" failed for ${pluginId}:`,
        error,
      );
    }
  }
  state.cleanupHandlers.delete(pluginId);
  state.shutdownHooks.delete(pluginId);

  const subscriptions = state.hookSubscriptions.get(pluginId) ?? [];
  for (const unsubscribe of subscriptions) {
    try {
      // Only an uninstall gives the worker groups up: the next version finds
      // the events that waited while it took over.
      await unsubscribe({ deleteGroup: reason === "uninstall" });
    } catch (error) {
      state.logger.error(`Failed to unsubscribe hook for ${pluginId}:`, error);
    }
  }
  state.hookSubscriptions.delete(pluginId);

  const jobs = state.pluginJobs.get(pluginId);
  if (jobs) {
    try {
      await jobs.deactivate({ reason });
    } catch (error) {
      state.logger.error(`Failed to stop jobs of ${pluginId}:`, error);
    }
    state.pluginJobs.delete(pluginId);
  }

  state.removeRouters({ pluginId });
  state.removeHttpHandlers({ pluginId });
  state.pluginMetadataRegistry.delete(pluginId);
  state.pluginPaths?.delete(pluginId);
  state.removeExtensionPoints({ pluginId });
  state.removeServices({ pluginId });

  state.removeAccessRules({ pluginId });
}
