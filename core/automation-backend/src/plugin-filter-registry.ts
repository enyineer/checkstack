import { createOwnedRegistry } from "@checkstack/backend-api";
import type { Filter, FilterRegistry } from "@checkstack/template-engine";
import type { FilterDefinition } from "@checkstack/automation-backend-api";

/**
 * The template engine's filter registry, extended with plugin contributions.
 *
 * Built-in filters (`default`, `upper`, ...) live in the wrapped registry and
 * can never be redefined. Plugin filters live in an owner-tracking registry
 * (`automation.filter`), so a duplicate name throws naming both plugins and an
 * uninstalled plugin's filters stop resolving.
 */
export interface PluginFilterRegistry extends FilterRegistry {
  /** Register a filter contributed by `owner`. Throws on a duplicate or a built-in name. */
  contribute(args: {
    owner: { pluginId: string };
    definition: FilterDefinition;
  }): void;
}

export function createPluginFilterRegistry({
  builtins,
}: {
  builtins: FilterRegistry;
}): PluginFilterRegistry {
  // Plugin filters are qualified `<pluginId>.<id>` ("prefix": the contributor
  // passes its local id). Templates and stored automations name the qualified
  // id, so two plugins can never shadow each other or a built-in.
  const contributed = createOwnedRegistry<{ id: string; filter: Filter }>({
    name: "automation.filter",
    idMode: "prefix",
  });
  // Retired local ids -> the qualified id they resolve to.
  const aliasTargets = new Map<string, string>();
  const resolve = (name: string): string => aliasTargets.get(name) ?? name;

  return {
    register: (name, filter) => builtins.register(name, filter),
    get: (name) => contributed.get(resolve(name))?.filter ?? builtins.get(name),
    has: (name) => contributed.has(resolve(name)) || builtins.has(name),
    list: () =>
      [...new Set([...builtins.list(), ...contributed.ids()])].toSorted(),
    contribute({ owner, definition }) {
      const { id, filter: transform, aliases = [] } = definition;
      if (builtins.has(id)) {
        throw new Error(
          `Filter "${id}" is a built-in template filter, so plugin '${owner.pluginId}' cannot register it unqualified; use a different id.`,
        );
      }
      const qualified = `${owner.pluginId}.${id}`;
      contributed.register({
        owner,
        definition: {
          id,
          filter: (value, ...args) => transform({ value, args }),
        },
      });
      for (const alias of aliases) {
        aliasTargets.set(`${owner.pluginId}.${alias}`, qualified);
      }
    },
  };
}
