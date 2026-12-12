import type { HookUnsubscribe } from "@checkstack/backend-api";
import { hasBackendPart } from "@checkstack/common";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";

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

/**
 * The metadata plugin id a package registered under, or `undefined` when it has
 * none (a package without a backend part, or one that never loaded).
 *
 * `recordedId` is the shared `plugins.metadata_plugin_id` every pod writes when
 * it loads the package, so any pod (and the originator) resolves the same
 * answer. `loadedId` is this pod's own record of what it loaded, the fallback
 * for the window before the row was written.
 */
export function resolveMetadataPluginId({
  recordedId,
  loadedId,
}: {
  recordedId: string | null | undefined;
  loadedId: string | undefined;
}): string | undefined {
  return recordedId || loadedId || undefined;
}

/** What `deletePluginData` and the auth cleanup need to know about a package. */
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

/**
 * What an uninstall with data deletion removes besides the package rows: the
 * metadata plugin ids (keys of `plugin_configs`) and their Postgres schemas.
 * The uninstall preview and `deletePluginData` both use the metadata id, so the
 * preview shows exactly what the delete drops (one schema for a bundle, not one
 * per package).
 */
export function uninstallDataTargets({
  rows,
}: {
  rows: readonly PackageRowIdentity[];
}): { pluginIds: string[]; schemasToDrop: string[] } {
  const { pluginIds } = metadataPluginIdsForPackages({ rows });
  return {
    pluginIds,
    schemasToDrop: pluginIds.map((pluginId) => getPluginSchemaName(pluginId)),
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
  cleanupHandlers: Map<string, Array<() => Promise<void>>>;
  shutdownHooks: Map<string, unknown[]>;
  hookSubscriptions: Map<string, HookUnsubscribe[]>;
  pluginHttpHandlers: Map<string, unknown>;
  pluginMetadataRegistry: Map<string, unknown>;
  /** Started jobs and workers of each plugin. */
  pluginJobs: Map<string, { deactivate: () => Promise<void> }>;
  /** Removes the plugin's versioned routers and contracts. */
  removeRouters: (args: { pluginId: string }) => void;
  /** Removes collectors the plugin owns and those left without a strategy. */
  removeCollectors: (args: {
    pluginId: string;
    remainingPluginIds: Set<string>;
  }) => void;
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
  state,
}: {
  pluginId: string;
  state: PluginTeardownState;
}): Promise<void> {
  const handlers = state.cleanupHandlers.get(pluginId) ?? [];
  for (const handler of handlers.toReversed()) {
    try {
      await handler();
    } catch (error) {
      state.logger.error(`Cleanup handler failed for ${pluginId}:`, error);
    }
  }
  state.cleanupHandlers.delete(pluginId);
  state.shutdownHooks.delete(pluginId);

  const subscriptions = state.hookSubscriptions.get(pluginId) ?? [];
  for (const unsubscribe of subscriptions) {
    try {
      await unsubscribe();
    } catch (error) {
      state.logger.error(`Failed to unsubscribe hook for ${pluginId}:`, error);
    }
  }
  state.hookSubscriptions.delete(pluginId);

  const jobs = state.pluginJobs.get(pluginId);
  if (jobs) {
    try {
      await jobs.deactivate();
    } catch (error) {
      state.logger.error(`Failed to stop jobs of ${pluginId}:`, error);
    }
    state.pluginJobs.delete(pluginId);
  }

  state.removeRouters({ pluginId });
  state.pluginHttpHandlers.delete(pluginId);
  state.pluginMetadataRegistry.delete(pluginId);
  state.removeExtensionPoints({ pluginId });

  state.removeCollectors({
    pluginId,
    remainingPluginIds: new Set(
      [...state.pluginMetadataRegistry.keys()].filter((id) => id !== pluginId),
    ),
  });
  state.removeAccessRules({ pluginId });
}
