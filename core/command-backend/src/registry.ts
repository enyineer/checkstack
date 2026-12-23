import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  CommandDefinition,
  ProviderSearchResult,
  RegisterSearchProviderOptions,
  SearchContext,
  SearchProviderDefinition,
} from "@checkstack/command-backend-api";
import {
  COMMAND_CATEGORY,
  type SearchResult,
} from "@checkstack/command-common";
import {
  assertQualifiedBy,
  assertValidGate,
  qualifyId,
  resolveOptionalText,
  resolveText,
  type Gate,
  type PluginMetadata,
} from "@checkstack/common";
import {
  registerSettings,
  unregisterSettingsByPluginId,
} from "./settings-registry";

/** Where a provider without an `order` sits: after entities (0) and commands (20). */
const DEFAULT_PROVIDER_ORDER = 100;

/** A provider as the registry stores it: results already resolved to wire form. */
export interface RegisteredSearchProvider {
  /** Qualified id (`<pluginId>.<providerId>`). */
  id: string;
  name: string;
  order: number;
  search(args: {
    query: string;
    context: SearchContext;
  }): Promise<GatedSearchResult[]>;
}

/** A wire result with the gate that decides who receives it. */
export interface GatedSearchResult {
  result: SearchResult;
  gate: Gate | undefined;
}

/**
 * Convert a provider result to the wire result, enforcing the namespace rule
 * (an unqualified id gets the plugin prefix, a dotted id must be the plugin's
 * own or one of the provider's declared aliases) and flattening `Text`. The gate
 * never crosses the wire: the router evaluates it.
 */
export function toSearchResult({
  pluginId,
  aliasNamespaces,
  result,
}: {
  pluginId: string;
  aliasNamespaces?: readonly string[];
  result: ProviderSearchResult;
}): GatedSearchResult {
  const { id, title, subtitle, category, gate, ...rest } = result;
  const qualifiedId = qualifyResultId({ pluginId, id, aliasNamespaces });
  if (gate) assertValidGate({ gate, where: `search result "${qualifiedId}"` });
  return {
    gate,
    result: {
      ...rest,
      id: qualifiedId,
      title: resolveText(title),
      subtitle: resolveOptionalText(subtitle),
      category: resolveText(category),
    },
  };
}

function qualifyResultId({
  pluginId,
  id,
  aliasNamespaces,
}: {
  pluginId: string;
  id: string;
  aliasNamespaces?: readonly string[];
}): string {
  if (!id.includes(".")) return qualifyId({ pluginId, localId: id });
  assertQualifiedBy({
    id,
    pluginId,
    kind: "command search result",
    allowedNamespaces: aliasNamespaces,
  });
  return id;
}

function commandProvider({
  plugin,
  commands,
}: {
  plugin: PluginMetadata;
  commands: CommandDefinition[];
}): RegisteredSearchProvider {
  const seen = new Set<string>();
  for (const command of commands) {
    if (seen.has(command.id)) {
      throw new Error(
        `Duplicate command "${plugin.pluginId}.${command.id}": plugin '${plugin.pluginId}' registered it twice.`,
      );
    }
    seen.add(command.id);
  }
  const searchable = commands.map((command) =>
    toSearchResult({
      pluginId: plugin.pluginId,
      result: {
        id: command.id,
        type: "command",
        title: command.label,
        subtitle: command.subtitle,
        iconName: command.iconName,
        // One glossary group for every command, never the plugin id.
        category: COMMAND_CATEGORY,
        shortcuts: command.shortcuts,
        route: command.route,
        gate: command.gate,
      },
    }),
  );
  return {
    id: qualifyId({ pluginId: plugin.pluginId, localId: "commands" }),
    name: `${plugin.pluginId} commands`,
    order: 20,
    search: async ({ query }) => {
      const q = query.toLowerCase();
      if (!q) return searchable;
      return searchable.filter(
        ({ result: command }) =>
          command.title.toLowerCase().includes(q) ||
          command.subtitle?.toLowerCase().includes(q) ||
          command.category.toLowerCase().includes(q),
      );
    },
  };
}

function wrapProvider({
  plugin,
  provider,
}: {
  plugin: PluginMetadata;
  provider: SearchProviderDefinition;
}): RegisteredSearchProvider {
  return {
    id: qualifyId({ pluginId: plugin.pluginId, localId: provider.id }),
    name: resolveText(provider.label),
    order: provider.order ?? DEFAULT_PROVIDER_ORDER,
    search: async ({ query, context }) => {
      const results = await provider.search({ query, context });
      return results.map((result) =>
        toSearchResult({
          pluginId: plugin.pluginId,
          aliasNamespaces: provider.aliasNamespaces,
          result,
        }),
      );
    },
  };
}

/**
 * The palette's provider registry. Instance-owned (created by the command
 * plugin's `register`), so tests and duplicate package copies never share
 * state. Providers are keyed `<pluginId>.<providerId>`; a duplicate id throws
 * naming both plugins and uninstall removes a plugin's providers.
 */
export function createCommandRegistry() {
  const providers = createOwnedRegistry<RegisteredSearchProvider>({
    name: "command.searchProvider",
    idMode: "verify",
  });

  return {
    /** Register everything one plugin contributes. */
    register({
      plugin,
      contribution,
    }: {
      plugin: PluginMetadata;
      contribution: RegisterSearchProviderOptions;
    }): void {
      const { commands, providers: custom, settings } = contribution;
      if (settings) {
        registerSettings({
          pluginId: plugin.pluginId,
          pages: settings.pages,
          sections: settings.sections,
          keywords: settings.keywords,
        });
      }
      const owner = { pluginId: plugin.pluginId };
      if (commands && commands.length > 0) {
        providers.register({
          owner,
          definition: commandProvider({ plugin, commands }),
        });
      }
      for (const provider of custom ?? []) {
        providers.register({
          owner,
          definition: wrapProvider({ plugin, provider }),
        });
      }
    },
    /** Remove a plugin's providers and settings; returns the provider count. */
    unregisterByPluginId({ pluginId }: { pluginId: string }): number {
      unregisterSettingsByPluginId(pluginId);
      return providers.unregisterByOwner({ pluginId }).length;
    },
    /** Every provider, lowest `order` first. */
    list(): RegisteredSearchProvider[] {
      return providers.list().toSorted((a, b) => a.order - b.order);
    },
  };
}

export type CommandRegistry = ReturnType<typeof createCommandRegistry>;
