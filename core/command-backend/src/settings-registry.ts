import { createOwnedList, createOwnedRegistry } from "@checkstack/backend-api";
import {
  applySettingsKeywords,
  buildSettingsRegistry,
  buildSettingsSearchIndex,
  filterVisibleSettings,
  gateTeamTypes,
  resolveSettingsPath,
  resolveOptionalText,
  resolveText,
  searchSettings,
  SETTINGS_GROUP_META,
  type ContributedSettingsSection,
  type ResolvedSettingsPage,
  type SettingsGroup,
  type SettingsPageDescriptor,
  type GatePrincipal,
  type SettingsKeywordContribution,
} from "@checkstack/common";
import type {
  FoundSettingsPage,
  SearchResult,
} from "@checkstack/command-common";

/**
 * Backend settings registry: every plugin registers its settings page
 * descriptors (and sections contributed to other plugins' pages) here, so the
 * command palette and the `findSettings` agent tool list exactly the pages the
 * settings UI renders, gated by the same `Gate`s.
 *
 * Process-local, but every pod loads every plugin and builds an identical
 * registry (same as the search providers), so a lookup is deterministic on
 * every pod. Never a queryable source of truth for user data.
 */
/** Settings pages, keyed `<pluginId>.<pageId>`; a duplicate page throws. */
const pageRegistry = createOwnedRegistry<SettingsPageDescriptor>({
  name: "command.settingsPage",
  idMode: "verify",
  idOf: (page) => `${page.pluginId}.${page.id}`,
});

/** Contributed sections, keyed `<pluginId>.<pageId>/<sectionId>`; a duplicate throws. */
const sectionRegistry = createOwnedRegistry<ContributedSettingsSection>({
  name: "command.settingsSection",
  idMode: "verify",
  idOf: (entry) => `${entry.pluginId}.${entry.pageId}/${entry.section.id}`,
});

/**
 * Runtime keyword providers. Each reads only state every pod builds
 * identically at boot (e.g. the registered secret stores), so the merged
 * keywords are the same on every pod.
 */
const keywordProviders = createOwnedList<
  () => readonly SettingsKeywordContribution[]
>({ name: "command.settingsKeywords" });

export function registerSettings({
  pluginId,
  pages = [],
  sections = [],
  keywords,
}: {
  pluginId: string;
  pages?: readonly SettingsPageDescriptor[];
  sections?: readonly ContributedSettingsSection[];
  /**
   * Search keywords derived at runtime for this plugin's own pages or the
   * sections it contributes. Read on every lookup, so a provider must be
   * cheap and synchronous.
   */
  keywords?: () => readonly SettingsKeywordContribution[];
}): void {
  for (const page of pages) {
    if (page.pluginId !== pluginId) {
      throw new Error(
        `Plugin "${pluginId}" may not register the settings page "${page.id}" owned by "${page.pluginId}".`,
      );
    }
  }
  for (const section of sections) {
    if (section.pluginId !== pluginId) {
      throw new Error(
        `Plugin "${pluginId}" may not register the settings section "${section.pageId}/${section.section.id}" contributed by "${section.pluginId}".`,
      );
    }
  }
  const owner = { pluginId };
  for (const page of pages) pageRegistry.register({ owner, definition: page });
  for (const section of sections) {
    sectionRegistry.register({ owner, definition: section });
  }
  if (keywords) keywordProviders.add({ owner, item: keywords });
}

export function unregisterSettingsByPluginId(pluginId: string): void {
  pageRegistry.unregisterByOwner({ pluginId });
  sectionRegistry.unregisterByOwner({ pluginId });
  keywordProviders.removeByOwner({ pluginId });
}

export function clearSettingsRegistry(): void {
  for (const { ownerPluginId } of [
    ...pageRegistry.entries(),
    ...sectionRegistry.entries(),
    ...keywordProviders.items(),
  ]) {
    unregisterSettingsByPluginId(ownerPluginId);
  }
}

/**
 * PURE: the runtime keyword contributions a plugin may make - only for pages
 * it owns or sections it contributes, so one plugin cannot make another
 * plugin's settings match unrelated words.
 */
export function ownedKeywordContributions({
  pluginId,
  contributions,
  pages,
  sections,
}: {
  pluginId: string;
  contributions: readonly SettingsKeywordContribution[];
  pages: readonly SettingsPageDescriptor[];
  sections: readonly ContributedSettingsSection[];
}): SettingsKeywordContribution[] {
  return contributions.filter((contribution) => {
    const ownsPage = pages.some(
      (page) => page.id === contribution.pageId && page.pluginId === pluginId,
    );
    if (ownsPage) return true;
    return (
      contribution.sectionId !== undefined &&
      sections.some(
        (section) =>
          section.pluginId === pluginId &&
          section.pageId === contribution.pageId &&
          section.section.id === contribution.sectionId,
      )
    );
  });
}

/** Every runtime keyword contribution, each limited to what its plugin owns. */
export function getSettingsKeywordContributions(): SettingsKeywordContribution[] {
  const pages = pageRegistry.list();
  const sections = sectionRegistry.list();
  return keywordProviders
    .items()
    .flatMap(({ ownerPluginId: pluginId, item: provide }) =>
      ownedKeywordContributions({
        pluginId,
        contributions: provide(),
        pages,
        sections,
      }),
    );
}

/**
 * Every registered page with contributed sections merged (orphans dropped)
 * and the runtime keywords applied, so the palette and `findSettings` find a
 * page by them.
 */
export function getResolvedSettingsPages(): ResolvedSettingsPage[] {
  return applySettingsKeywords({
    pages: buildSettingsRegistry({
      pages: pageRegistry.list(),
      sections: sectionRegistry.list(),
    }).pages,
    contributions: getSettingsKeywordContributions(),
  });
}

/**
 * The team-scopable resource types the given pages' gates depend on: every
 * team-scoped procedure's type, parent type and sibling creator types
 * (`gateTeamTypes`). The router probes ONLY these (a handful) for the
 * caller's team grants.
 */
export function collectGateResourceTypes({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): Set<string> {
  const types = new Set<string>();
  for (const page of pages) {
    for (const { gate } of page.sections) {
      for (const type of gateTeamTypes({ gate })) types.add(type);
    }
  }
  return types;
}

/** PURE: the visible pages as `findSettings` results, ranked by the query. */
export function findVisibleSettings({
  pages,
  principal,
  query,
  group,
  limit = 20,
}: {
  pages: readonly ResolvedSettingsPage[];
  principal: GatePrincipal;
  query?: string;
  group?: SettingsGroup;
  limit?: number;
}): FoundSettingsPage[] {
  const visible = filterVisibleSettings({ pages, principal }).filter(
    (page) => group === undefined || page.group === group,
  );
  let ordered: ResolvedSettingsPage[] = visible;
  if (query && query.trim().length > 0) {
    // Rank pages by their best page/section/field hit; pages without a hit
    // are dropped.
    const hits = searchSettings({
      index: buildSettingsSearchIndex({ pages: visible }),
      query,
      limit: 500,
    });
    const seen = new Set<string>();
    ordered = [];
    for (const hit of hits) {
      if (seen.has(hit.entry.pageId)) continue;
      seen.add(hit.entry.pageId);
      const page = visible.find((p) => p.id === hit.entry.pageId);
      if (page) ordered.push(page);
    }
  }
  return ordered.slice(0, limit).map((page) => ({
    id: page.id,
    group: page.group,
    label: resolveText(page.label),
    description: resolveText(page.description),
    path: resolveSettingsPath({ page }),
    breadcrumb: `Settings > ${SETTINGS_GROUP_META[page.group].label} > ${resolveText(page.label)}`,
    sections: page.sections.map((section) => ({
      id: section.id,
      label: resolveText(section.label),
      description: resolveOptionalText(section.description),
      path: resolveSettingsPath({ page, section: section.id }),
      fields: (section.fields ?? []).map((f) => resolveText(f.label)),
      tools: [...(section.aiTools ?? [])],
    })),
  }));
}

/** PURE: palette results (`type: "setting"`) for the visible pages. */
/**
 * PURE: the keyword contributions for pages and sections the caller may see
 * (a section keyword only when that section is visible).
 */
export function visibleSettingsKeywords({
  pages,
  principal,
  contributions,
}: {
  pages: readonly ResolvedSettingsPage[];
  principal: GatePrincipal;
  contributions: readonly SettingsKeywordContribution[];
}): SettingsKeywordContribution[] {
  const visible = filterVisibleSettings({ pages, principal });
  return contributions.filter((contribution) => {
    const page = visible.find((p) => p.id === contribution.pageId);
    if (!page) return false;
    return (
      contribution.sectionId === undefined ||
      page.sections.some((section) => section.id === contribution.sectionId)
    );
  });
}

export function settingsSearchResults({
  pages,
  principal,
  query,
  limit = 8,
}: {
  pages: readonly ResolvedSettingsPage[];
  principal: GatePrincipal;
  query: string;
  limit?: number;
}): SearchResult[] {
  const visible = filterVisibleSettings({ pages, principal });
  const hits = searchSettings({
    index: buildSettingsSearchIndex({ pages: visible }),
    query,
    limit,
  });
  return hits.map(({ entry }) => {
    const page = visible.find((p) => p.id === entry.pageId);
    return {
      id: ["settings", entry.pageId, entry.sectionId, entry.fieldId]
        .filter(Boolean)
        .join("."),
      type: "setting" as const,
      title: entry.label,
      subtitle: entry.breadcrumb,
      iconName: page?.icon,
      category: "Settings",
      route: entry.path,
    };
  });
}
