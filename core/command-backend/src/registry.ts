import { createExtensionPoint } from "@checkstack/backend-api";
import type { SearchResult } from "@checkstack/command-common";
import type { FilterAccessibleIds } from "./search-access";
import {
  type PluginMetadata,
  type AccessRule,
  type LucideIconName,
  type ContributedSettingsSection,
  type SettingsPageDescriptor,
  type SettingsKeywordContribution,
} from "@checkstack/common";
import {
  registerSettings,
  unregisterSettingsByPluginId,
  clearSettingsRegistry,
} from "./settings-registry";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Context provided to search providers during search operations.
 */
export interface SearchContext {
  /** The user's access rule IDs for filtering results */
  userAccessRules: string[];
  /**
   * Narrow entity ids to the ones the CALLER may access (global rule + team
   * grants + team-private visibility; anonymous callers via the anonymous
   * role). The palette endpoints carry no contract access rule, so every
   * provider returning ENTITY results MUST filter them through this - the
   * registry cannot know which entity type a result refers to.
   */
  filterAccessibleIds: FilterAccessibleIds;
}

/**
 * A command definition for simple registration.
 * Access rules will be automatically qualified using the plugin's metadata.
 */
export interface CommandDefinition {
  /** Unique command ID (will be prefixed with plugin ID) */
  id: string;
  title: string;
  subtitle?: string;
  /** Icon name (Lucide PascalCase, e.g., 'AlertCircle') */
  iconName?: LucideIconName;
  /** Keyboard shortcuts, e.g. ["meta+shift+i", "ctrl+shift+i"] */
  shortcuts?: string[];
  /** Route to navigate to when executed */
  route: string;
  /** Access rules required (will be auto-qualified with plugin ID) */
  requiredAccessRules?: AccessRule[];
  /**
   * Team-capability gate, mirroring a route's `manageCapability`. When set, a
   * team-scoped caller who can create/manage `objectType` (or its `parentType`)
   * still sees this command even without the global `requiredAccessRules`.
   * Declare it on any command whose target surface is team-scopable, or the
   * palette hides the action from the people allowed to run it.
   */
  manageCapability?: { objectType: string; parentType?: string };
}

/**
 * A backend search provider that contributes results to the command palette.
 */
export interface BackendSearchProvider {
  /** Unique identifier for this provider */
  id: string;
  /** Display name for the provider category */
  name: string;
  /** Higher priority = appears first in results (default: 0) */
  priority?: number;
  /**
   * Search function that returns results matching the query.
   * `requiredAccessRules` on results are enforced by the registry, but ENTITY
   * visibility is the provider's job: filter entity ids through
   * `context.filterAccessibleIds` before returning them.
   */
  search: (
    query: string,
    context: SearchContext
  ) => Promise<SearchResult[]> | SearchResult[];
}

/**
 * What a plugin contributes to the command palette. The contributing plugin is
 * known from the extension point handle, so ids and access rules are qualified
 * with it automatically.
 */
export interface RegisterSearchProviderOptions {
  /**
   * Simple command definitions. These will be automatically:
   * - Converted to a search provider
   * - Have access rules qualified with pluginId
   * - Be searchable by title, subtitle, and category
   */
  commands?: CommandDefinition[];

  /**
   * Custom search provider for more complex search logic.
   * Use this for entity search (e.g., catalog systems).
   * Access rules in returned results will be auto-qualified.
   */
  provider?: Omit<BackendSearchProvider, "id"> & {
    /** Provider ID (will be prefixed with plugin ID) */
    id: string;
  };

  /**
   * Settings page descriptors this plugin owns (from its `*-common`, built
   * with `defineSettingsPage`) and sections it contributes to other plugins'
   * pages (`defineSettingsSection`). They become palette results of type
   * `setting` and are listed by the `command.findSettings` agent tool, gated
   * by each section's `SettingsGate` - so do NOT also register a navigation
   * command for the same page.
   */
  settings?: {
    pages?: SettingsPageDescriptor[];
    sections?: ContributedSettingsSection[];
    /**
     * Search keywords only known at runtime (e.g. the names of the backends
     * registered on this instance) for this plugin's own pages or the
     * sections it contributes. Read on every settings lookup: keep it cheap
     * and derived from state every pod builds the same way.
     */
    keywords?: () => readonly SettingsKeywordContribution[];
  };
}

// =============================================================================
// EXTENSION POINT
// =============================================================================

/**
 * The command palette's extension point. Contribute from `init`:
 * `env.getExtensionPoint(searchProviderExtensionPoint).register({...})`.
 */
export interface SearchProviderExtensionPoint {
  register(contribution: RegisterSearchProviderOptions): void;
}

/**
 * Contribute commands, search results and settings pages to the command
 * palette and the `command.findSettings` agent tool.
 */
export const searchProviderExtensionPoint =
  createExtensionPoint<SearchProviderExtensionPoint>(
    "command.searchProvider",
  );

// =============================================================================
// INTERNAL REGISTRY
// =============================================================================

const searchProviders = new Map<string, BackendSearchProvider>();

/**
 * Register a search provider with the command palette on behalf of `plugin`.
 * Plugins do not call this directly; they use
 * `env.getExtensionPoint(searchProviderExtensionPoint)`.
 *
 * @example Simple command registration (in `init`):
 * ```ts
 * env.getExtensionPoint(searchProviderExtensionPoint).register({
 *   commands: [
 *     {
 *       id: "create",
 *       title: "Create incident",
 *       subtitle: "Report a new incident",
 *       iconName: "AlertCircle",
 *       shortcuts: ["meta+shift+i", "ctrl+shift+i"],
 *       route: "/incidents?action=create",
 *       requiredAccessRules: [access.incidentManage],
 *     },
 *   ],
 * });
 * ```
 *
 * @example Custom entity provider:
 * ```ts
 * env.getExtensionPoint(searchProviderExtensionPoint).register({
 *   provider: {
 *     id: "systems",
 *     name: "Systems",
 *     priority: 100,
 *     search: async (query, { filterAccessibleIds }) => {
 *       const systems = await db.select().from(schema.systems);
 *       const readable = await filterAccessibleIds({
 *         pluginMetadata,
 *         rule: catalogAccess.system.read,
 *         ids: systems.map((s) => s.id),
 *       });
 *       return systems
 *         .filter(s => readable.has(s.id) && s.name.includes(query))
 *         .map(s => ({
 *         id: s.id,
 *         type: "entity",
 *         title: s.name,
 *         category: "Systems",
 *         route: `/systems/${s.id}`,
 *       }));
 *     },
 *   },
 * });
 * ```
 */
export function registerSearchProviderFor({
  plugin: pluginMetadata,
  contribution,
}: {
  plugin: PluginMetadata;
  contribution: RegisterSearchProviderOptions;
}): void {
  const { commands, provider, settings } = contribution;

  if (settings) {
    registerSettings({
      pluginId: pluginMetadata.pluginId,
      pages: settings.pages,
      sections: settings.sections,
      keywords: settings.keywords,
    });
  }

  // Register commands as a search provider
  if (commands && commands.length > 0) {
    const commandProvider = createCommandProvider(pluginMetadata, commands);
    searchProviders.set(commandProvider.id, commandProvider);
  }

  // Register custom provider with auto-qualified access rules
  if (provider) {
    const qualifiedProvider = createQualifiedProvider(pluginMetadata, provider);
    searchProviders.set(qualifiedProvider.id, qualifiedProvider);
  }
}

/**
 * Create a search provider from command definitions.
 */
function createCommandProvider(
  pluginMetadata: PluginMetadata,
  commands: CommandDefinition[]
): BackendSearchProvider {
  // Pre-qualify all access rules and build SearchResult objects
  const searchableCommands: SearchResult[] = commands.map((cmd) => ({
    id: `${pluginMetadata.pluginId}.${cmd.id}`,
    type: "command" as const,
    title: cmd.title,
    subtitle: cmd.subtitle,
    iconName: cmd.iconName,
    category: capitalize(pluginMetadata.pluginId),
    shortcuts: cmd.shortcuts,
    route: cmd.route,
    requiredAccessRules: cmd.requiredAccessRules?.map((rule) =>
      rule.qualifiedId
    ),
    manageCapability: cmd.manageCapability,
  }));

  return {
    id: `${pluginMetadata.pluginId}.commands`,
    name: `${capitalize(pluginMetadata.pluginId)} Commands`,
    priority: 80, // Commands have medium-high priority
    search: (query) => {
      const q = query.toLowerCase();

      // Return all if no query
      if (!q) return searchableCommands;

      // Filter by title, subtitle, or category
      return searchableCommands.filter(
        (cmd) =>
          cmd.title.toLowerCase().includes(q) ||
          cmd.subtitle?.toLowerCase().includes(q) ||
          cmd.category.toLowerCase().includes(q)
      );
    },
  };
}

/**
 * Wrap a custom provider to auto-qualify access rules in results.
 */
function createQualifiedProvider(
  pluginMetadata: PluginMetadata,
  provider: BackendSearchProvider
): BackendSearchProvider {
  return {
    ...provider,
    id: `${pluginMetadata.pluginId}.${provider.id}`,
    search: async (query, context) => {
      const results = await provider.search(query, context);

      // Auto-qualify access rule IDs in results
      return results.map((result) => ({
        ...result,
        id: result.id.includes(".")
          ? result.id
          : `${pluginMetadata.pluginId}.${result.id}`,
        requiredAccessRules: result.requiredAccessRules?.map((ruleId) =>
          // If already qualified (contains the plugin ID prefix), leave it
          ruleId.startsWith(`${pluginMetadata.pluginId}.`)
            ? ruleId
            : `${pluginMetadata.pluginId}.${ruleId}`
        ),
      }));
    },
  };
}

/**
 * Capitalize first letter of a string.
 */
function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Unregister a search provider.
 */
export function unregisterSearchProvider(providerId: string): void {
  searchProviders.delete(providerId);
}

/**
 * Unregister all search providers for a given plugin ID.
 * Called automatically when a plugin is deregistered.
 * @returns The number of providers removed
 */
export function unregisterProvidersByPluginId(pluginId: string): number {
  unregisterSettingsByPluginId(pluginId);
  let removed = 0;
  for (const [id] of searchProviders) {
    if (id.startsWith(`${pluginId}.`)) {
      searchProviders.delete(id);
      removed++;
    }
  }
  return removed;
}

/**
 * Get all registered search providers, sorted by priority (descending).
 * @internal Used by the command router
 */
export function getSearchProviders(): BackendSearchProvider[] {
  return [...searchProviders.values()].toSorted(
    (a, b) => (b.priority ?? 0) - (a.priority ?? 0)
  );
}

/**
 * Clear all registrations. Useful for testing.
 */
export function clearRegistry(): void {
  searchProviders.clear();
  clearSettingsRegistry();
}
