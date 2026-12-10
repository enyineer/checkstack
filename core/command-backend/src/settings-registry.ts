import {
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
const pagesByPlugin = new Map<string, readonly SettingsPageDescriptor[]>();
const sectionsByPlugin = new Map<
  string,
  readonly ContributedSettingsSection[]
>();

export function registerSettings({
  pluginId,
  pages = [],
  sections = [],
}: {
  pluginId: string;
  pages?: readonly SettingsPageDescriptor[];
  sections?: readonly ContributedSettingsSection[];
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
  if (pages.length > 0) pagesByPlugin.set(pluginId, pages);
  if (sections.length > 0) sectionsByPlugin.set(pluginId, sections);
}

export function unregisterSettingsByPluginId(pluginId: string): void {
  pagesByPlugin.delete(pluginId);
  sectionsByPlugin.delete(pluginId);
}

export function clearSettingsRegistry(): void {
  pagesByPlugin.clear();
  sectionsByPlugin.clear();
}

/** Every registered page with contributed sections merged (orphans dropped). */
export function getResolvedSettingsPages(): ResolvedSettingsPage[] {
  return buildSettingsRegistry({
    pages: [...pagesByPlugin.values()].flat(),
    sections: [...sectionsByPlugin.values()].flat(),
  }).pages;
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
    breadcrumb: `Settings / ${SETTINGS_GROUP_META[page.group].label} / ${resolveText(page.label)}`,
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
