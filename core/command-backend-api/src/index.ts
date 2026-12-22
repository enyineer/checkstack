import { createExtensionPoint } from "@checkstack/backend-api";
import type { SearchResult } from "@checkstack/command-common";
import type {
  AccessRule,
  ContributedSettingsSection,
  LucideIconName,
  SettingsKeywordContribution,
  SettingsPageDescriptor,
  Text,
} from "@checkstack/common";
import type { FilterAccessibleIds } from "./search-access";

export {
  createFilterAccessibleIds,
  type FilterAccessibleIds,
} from "./search-access";

/** Who is searching. Providers use it to personalise, never to authorize. */
export type SearchPrincipal =
  | { kind: "anonymous" }
  | { kind: "user" | "application" | "service"; id: string };

/** Everything a provider's `search` receives besides the query. */
export interface SearchContext {
  /** The caller. Entity visibility still goes through `filterAccessibleIds`. */
  principal: SearchPrincipal;
  /** BCP 47 locale the results should be written in (English-only in 1.0). */
  locale: string;
  /** Upper bound on results the palette will show from this provider. */
  limit: number;
  /** Aborted when the palette request ends or the provider is too slow. */
  signal: AbortSignal;
  /** The caller's access rule IDs (the Anonymous role's for a guest). */
  userAccessRules: string[];
  /**
   * Narrow entity ids to the ones the CALLER may access (global rule + team
   * grants + team-private visibility; anonymous callers via the anonymous
   * role). Every provider returning ENTITY results MUST filter them through
   * this - the registry cannot know which entity type a result refers to.
   */
  filterAccessibleIds: FilterAccessibleIds;
}

/**
 * A result a provider returns. Labels are `Text`, access rules are the real
 * `AccessRule` objects (so a plugin may reference another plugin's rule), and
 * the registry turns it into the wire `SearchResult`.
 */
export interface ProviderSearchResult {
  /** Local id (qualified for the provider's plugin) or already `<pluginId>.<id>`. */
  id: string;
  type: SearchResult["type"];
  title: Text;
  subtitle?: Text;
  category: Text;
  score?: number;
  iconName?: string;
  route?: string;
  shortcuts?: string[];
  requiredAccessRules?: AccessRule[];
  manageCapability?: { objectType: string; parentType?: string };
}

/** A search provider that contributes results to the command palette. */
export interface SearchProviderDefinition {
  /** Local id; stored as `<pluginId>.<id>`. */
  id: string;
  /** Display name of the provider. */
  name: Text;
  /** Higher priority = appears first (default 0; commands use 80, entities 100). */
  priority?: number;
  /**
   * Extra id namespaces this provider's results may use (ids that predate the
   * plugin owning them). Without it a dotted result id must be prefixed by the
   * contributing plugin.
   */
  aliasNamespaces?: readonly string[];
  /**
   * Return the results matching `query` (empty query = the browse list).
   * `requiredAccessRules` on results are enforced by the host; ENTITY
   * visibility is the provider's job via `context.filterAccessibleIds`.
   */
  search(args: {
    query: string;
    context: SearchContext;
  }): Promise<ProviderSearchResult[]> | ProviderSearchResult[];
}

/** A command definition for simple registration. */
export interface CommandDefinition {
  /** Local command id (stored as `<pluginId>.<id>`). */
  id: string;
  title: Text;
  subtitle?: Text;
  /** Icon name (Lucide PascalCase, e.g., 'AlertCircle') */
  iconName?: LucideIconName;
  /** Keyboard shortcuts, e.g. ["meta+shift+i", "ctrl+shift+i"] */
  shortcuts?: string[];
  /** Route to navigate to when executed */
  route: string;
  /** Access rules required (any plugin's rule objects are allowed). */
  requiredAccessRules?: AccessRule[];
  /**
   * Team-capability gate, mirroring a route's `manageCapability`. Declare it on
   * any command whose target surface is team-scopable, or the palette hides the
   * action from the people allowed to run it.
   */
  manageCapability?: { objectType: string; parentType?: string };
}

/** What a plugin contributes to the command palette. */
export interface RegisterSearchProviderOptions {
  /** Simple commands, searchable by title, subtitle and category. */
  commands?: CommandDefinition[];
  /**
   * Custom search providers (entity search). A plugin may contribute several;
   * a duplicate id throws naming both plugins.
   */
  providers?: SearchProviderDefinition[];
  /**
   * Settings page descriptors this plugin owns (built with
   * `defineSettingsPage`) and sections it contributes to other plugins' pages.
   * They become palette results of type `setting` and are listed by the
   * `command.findSettings` agent tool.
   */
  settings?: {
    pages?: SettingsPageDescriptor[];
    sections?: ContributedSettingsSection[];
    /** Runtime-only keywords; read on every settings lookup, keep it cheap. */
    keywords?: () => readonly SettingsKeywordContribution[];
  };
}

/**
 * The command palette's extension point. Contribute from `init`:
 * `env.getExtensionPoint(searchProviderExtensionPoint).register({...})`.
 */
export interface SearchProviderExtensionPoint {
  register(contribution: RegisterSearchProviderOptions): void;
}

/**
 * Contribute command palette search results (entities, pages, settings) that
 * the palette and the `command.findSettings` agent tool query.
 */
export const searchProviderExtensionPoint =
  createExtensionPoint<SearchProviderExtensionPoint>({
    id: "command.searchProvider",
    contributions: { register: "call" },
    description: "Contribute command palette search results (entities, pages, settings) that the palette and the `command.findSettings` agent tool query.",
    since: "1.0.0",
  });
