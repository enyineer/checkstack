import { pluginError } from "@checkstack/common/host";
import { type ClientsSpec, type RpcClient } from "@checkstack/backend-api";
import { clientDefinitionOf, isOptionalClient } from "@checkstack/backend-api/host";

/**
 * One ordering edge a plugin's `registerInit({ clients })` asks for: the
 * `consumer` wants the `provider` initialized first.
 */
export interface ClientEdge {
  consumer: string;
  provider: string;
}

/**
 * The ordering edges and the boot-time checks of every plugin's `clients`.
 *
 * - A plugin that is installed yields an edge `provider -> consumer`.
 * - A REQUIRED client of a plugin that is not installed fails the boot, naming
 *   both plugins, instead of failing at call time.
 * - An `optional(...)` client of a missing plugin yields no edge.
 *
 * The edges are SOFT: the sorter drops one that would close a cycle, because a
 * client is only used at call time (two plugins may call each other).
 */
export function collectClientEdges({
  plugins,
  knownPluginIds = [],
}: {
  plugins: ReadonlyArray<{ pluginId: string; clients?: ClientsSpec }>;
  /**
   * Ids that serve an API without being sorted plugins (core routers such as
   * the plugin manager). A required client of one is satisfied, with no edge.
   */
  knownPluginIds?: Iterable<string>;
}): ClientEdge[] {
  const sorted = new Set(plugins.map((plugin) => plugin.pluginId));
  const installed = new Set([...sorted, ...knownPluginIds]);
  const edges: ClientEdge[] = [];
  for (const { pluginId, clients } of plugins) {
    for (const [name, entry] of Object.entries(clients ?? {})) {
      const provider = clientDefinitionOf(entry).pluginId;
      if (provider === pluginId) continue;
      if (sorted.has(provider)) {
        edges.push({ consumer: pluginId, provider });
        continue;
      }
      if (installed.has(provider)) continue;
      if (!isOptionalClient(entry)) {
        throw pluginError({ code: "CSP214", message: `Plugin '${pluginId}' declares the client '${name}' of plugin '${provider}', which is not installed. ` +
            `Install '${provider}', or declare the client with optional(...) so '${pluginId}' can run without it.` });
      }
    }
  }
  return edges;
}

/**
 * Build the typed clients one plugin receives: `forPlugin(definition)` for each
 * entry, `undefined` for an `optional(...)` entry whose plugin is not installed.
 */
export function resolveClients({
  clients,
  installedPluginIds,
  rpcClient,
}: {
  clients: ClientsSpec | undefined;
  /** Every plugin id this instance serves (sorted plugins and core routers). */
  installedPluginIds: ReadonlySet<string>;
  rpcClient: RpcClient;
}): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  for (const [name, entry] of Object.entries(clients ?? {})) {
    const definition = clientDefinitionOf(entry);
    resolved[name] =
      isOptionalClient(entry) && !installedPluginIds.has(definition.pluginId)
        ? undefined
        : rpcClient.forPlugin(definition);
  }
  return resolved;
}
