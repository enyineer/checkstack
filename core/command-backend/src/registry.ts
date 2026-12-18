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
  qualifyId,
  resolveOptionalText,
  resolveText,
  type PluginMetadata,
} from "@checkstack/common";
import {
  registerSettings,
  unregisterSettingsByPluginId,
} from "./settings-registry";

/** A provider as the registry stores it: results already resolved to wire form. */
export interface RegisteredSearchProvider {
  /** Qualified id (`<pluginId>.<providerId>`). */
  id: string;
  name: string;
  priority: number;
  search(args: {
    query: string;
    context: SearchContext;
  }): Promise<SearchResult[]>;
}

/**
 * Convert a provider result to the wire result, enforcing the namespace rule
 * (an unqualified id gets the plugin prefix, a dotted id must be the plugin's
 * own or one of the provider's declared aliases) and flattening `Text` and
 * `AccessRule` objects. Rule ids are NOT prefixed: a plugin may require
 * another plugin's rule, and a rule object already carries its qualified id.
 */
export function toSearchResult({
  pluginId,
  aliasNamespaces,
  result,
}: {
  pluginId: string;
  aliasNamespaces?: readonly string[];
  result: ProviderSearchResult;
}): SearchResult {
  const { id, title, subtitle, category, requiredAccessRules, ...rest } =
    result;
  return {
    ...rest,
    id: qualifyResultId({ pluginId, id, aliasNamespaces }),
    title: resolveText(title),
    subtitle: resolveOptionalText(subtitle),
    category: resolveText(category),
    requiredAccessRules: requiredAccessRules?.map((rule) => rule.qualifiedId),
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
        title: command.title,
        subtitle: command.subtitle,
        iconName: command.iconName,
        // One glossary group for every command, never the plugin id.
        category: COMMAND_CATEGORY,
        shortcuts: command.shortcuts,
        route: command.route,
        requiredAccessRules: command.requiredAccessRules,
        manageCapability: command.manageCapability,
      },
    }),
  );
  return {
    id: qualifyId({ pluginId: plugin.pluginId, localId: "commands" }),
    name: `${plugin.pluginId} commands`,
    priority: 80,
    search: async ({ query }) => {
      const q = query.toLowerCase();
      if (!q) return searchable;
      return searchable.filter(
        (command) =>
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
    name: resolveText(provider.name),
    priority: provider.priority ?? 0,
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
    /** Every provider, highest priority first. */
    list(): RegisteredSearchProvider[] {
      return providers.list().toSorted((a, b) => b.priority - a.priority);
    },
  };
}

export type CommandRegistry = ReturnType<typeof createCommandRegistry>;
