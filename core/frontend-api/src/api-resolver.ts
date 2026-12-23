import { pluginError } from "@checkstack/common";
import type { ApiRef } from "./api-ref";
import type { ApiRegistry } from "./api-context";
import type { FrontendPlugin } from "./plugin";
import { CORE_API_REF_NAMESPACE, HOST_OWNED_API_REF_IDS } from "./core-apis";

type PluginApi = NonNullable<FrontendPlugin["apis"]>[number];

/**
 * What a plugin may provide through `FrontendPlugin.apis`. PURE: throws a
 * descriptive error when the plugin may not register `apis`, so the registry
 * rejects the whole plugin BEFORE any state changes.
 *
 *  - a ref id is provided by ONE plugin (the error names both);
 *  - a ref the host owns (`core.logger`, `core.fetch`, `core.rpc`) can never
 *    be provided by a plugin;
 *  - the `core.` namespace is for first-party plugins (the platform auth plugin
 *    replaces the host's `core.access` placeholder);
 *  - a plugin loaded at runtime (not first-party) namespaces its refs with its
 *    plugin id (`<pluginId>.<name>`).
 */
export function assertApisProvidable({
  plugin,
  registered,
  firstParty,
}: {
  plugin: FrontendPlugin;
  /** The already-registered plugins. */
  registered: readonly FrontendPlugin[];
  firstParty: boolean;
}): void {
  const pluginId = plugin.metadata.pluginId;
  const taken = new Map<string, string>();
  for (const other of registered) {
    for (const api of other.apis ?? []) {
      taken.set(api.ref.id, other.metadata.pluginId);
    }
  }
  for (const api of plugin.apis ?? []) {
    const id = api.ref.id;
    if (HOST_OWNED_API_REF_IDS.includes(id)) {
      throw pluginError({ code: "CSP604", message: `Plugin "${pluginId}" cannot provide api "${id}": the host owns it.` });
    }
    if (!firstParty && id.startsWith(CORE_API_REF_NAMESPACE)) {
      throw pluginError({ code: "CSP604", message: `Plugin "${pluginId}" cannot provide api "${id}": the "${CORE_API_REF_NAMESPACE}" namespace is reserved for the platform.` });
    }
    if (!firstParty && !id.startsWith(`${pluginId}.`)) {
      throw pluginError({ code: "CSP604", message: `Api ref id "${id}" of plugin "${pluginId}" must start with "${pluginId}.": refs of a plugin loaded at runtime are namespaced by the plugin id.` });
    }
    const other = taken.get(id);
    if (other !== undefined) {
      throw pluginError({ code: "CSP604", message: `Api "${id}" is provided by both plugin "${other}" and plugin "${pluginId}".` });
    }
    taken.set(id, pluginId);
  }
}

/** An implementation the host registers itself. */
export interface HostApi {
  ref: ApiRef<unknown>;
  impl: unknown;
}

/**
 * Builds the app's {@link ApiRegistry} from the host's APIs and the plugins'
 * `apis`, and KEEPS the instances it built between calls.
 *
 *  - Resolution is lazy and topological: a factory's `deps.get(ref)` resolves
 *    that ref on demand, so the result never depends on which plugin
 *    registered first (a locally bundled plugin, a remote that arrived later).
 *    A dependency cycle throws, naming the cycle.
 *  - Instances are memoized: when the plugin set changes, an API is rebuilt
 *    only when its factory changed or one of the instances it read changed, so
 *    a stateful API keeps its instance while an unrelated plugin installs.
 *  - A plugin api replaces a host api of the same ref (the platform auth plugin
 *    replaces the host's access placeholder); a factory that throws is logged
 *    and its ref stays unresolved.
 */
export function createApiResolver(): {
  resolve(args: {
    hostApis: readonly HostApi[];
    plugins: readonly FrontendPlugin[];
  }): ApiRegistry;
} {
  interface CacheEntry {
    factory: PluginApi["factory"];
    reads: Map<string, unknown>;
    instance: unknown;
  }
  const cache = new Map<string, CacheEntry>();

  return {
    resolve({ hostApis, plugins }) {
      const providers = new Map<string, PluginApi>();
      for (const plugin of plugins) {
        for (const api of plugin.apis ?? []) providers.set(api.ref.id, api);
      }
      const host = new Map(hostApis.map(({ ref, impl }) => [ref.id, impl]));
      const resolved = new Map<string, unknown>();
      const failed = new Set<string>();

      const resolveRef = ({
        id,
        path,
      }: {
        id: string;
        path: readonly string[];
      }): unknown => {
        if (resolved.has(id)) return resolved.get(id);
        const provider = providers.get(id);
        if (!provider) return host.get(id);
        if (path.includes(id)) {
          throw pluginError({ code: "CSP610", message: `Api dependency cycle: ${[...path, id].join(" -> ")}` });
        }
        const cached = cache.get(id);
        if (
          cached &&
          cached.factory === provider.factory &&
          [...cached.reads].every(([dep, instance]) =>
            Object.is(resolveRef({ id: dep, path: [...path, id] }), instance),
          )
        ) {
          resolved.set(id, cached.instance);
          return cached.instance;
        }
        const reads = new Map<string, unknown>();
        const instance = provider.factory({
          get: <T>(ref: ApiRef<T>): T => {
            const value = resolveRef({ id: ref.id, path: [...path, id] });
            reads.set(ref.id, value);
            return value as T;
          },
        });
        cache.set(id, { factory: provider.factory, reads, instance });
        resolved.set(id, instance);
        return instance;
      };

      for (const id of providers.keys()) {
        try {
          resolveRef({ id, path: [] });
        } catch (error) {
          failed.add(id);
          cache.delete(id);
          console.error(`❌ Failed to build api "${id}":`, error);
        }
      }
      // Drop instances of refs that no plugin provides any more.
      for (const id of cache.keys()) if (!providers.has(id)) cache.delete(id);

      const registry: ApiRegistry = new Map(host);
      for (const [id, instance] of resolved) {
        if (providers.has(id) && !failed.has(id)) registry.set(id, instance);
      }
      return registry;
    },
  };
}
