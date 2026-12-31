import { isRuleGranted } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import {
  TELEMETRY_STORY_SOURCE_KIND,
  TelemetryApi,
  telemetryAccess,
  telemetryResourceTypes,
} from "@checkstack/telemetry-common";
import { storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";
import { sourceEditHref } from "./lib/source-editor.logic";

/**
 * Resolves `telemetry` story links to sources. `sources` is the list the
 * viewer may read (the API filters it) and `editableIds` the ones they may
 * also change: the link opens the source EDITOR, which needs the update
 * permission, so a source they can only read (or cannot read, or that is gone)
 * resolves to null and the link is hidden instead of leading to a denied page.
 * Pure given the two lists.
 */
export function resolveTelemetryStoryLinks({
  links,
  sources,
  editableIds,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  sources: ReadonlyArray<{ id: string; name: string }>;
  editableIds: ReadonlySet<string>;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  const byId = new Map(sources.filter((source) => editableIds.has(source.id)).map((source) => [source.id, source]));
  return Object.fromEntries(
    links.map((link) => {
      const source =
        link.kindId === TELEMETRY_STORY_SOURCE_KIND ? byId.get(link.resourceId) : undefined;
      return [
        storyLinkKey(link),
        source ? { name: source.name, href: sourceEditHref({ sourceId: source.id }) } : null,
      ];
    }),
  );
}

/**
 * Which of `ids` the viewer may change: all of them for a holder of the global
 * manage rule, otherwise the ones a team grant covers.
 */
export async function loadEditableSourceIds({
  client,
  ids,
}: Pick<Parameters<StoryLinkResolver["resolve"]>[0], "client"> & { ids: string[] }): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const auth = client(AuthApi);
  const { accessRules } = await auth.getMyAccessRules.call({});
  if (isRuleGranted({ granted: accessRules, rule: telemetryAccess.manage })) return new Set(ids);
  const { accessibleIds } = await auth.listMyAccessibleResources.call({
    objectType: telemetryResourceTypes.source,
    resourceIds: ids.slice(0, 500),
    action: "manage",
  });
  return new Set(accessibleIds);
}

export const resolveTelemetryLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const { sources } = await client(TelemetryApi).listSources.call({});
  const editableIds = await loadEditableSourceIds({
    client,
    ids: links.filter((link) => link.kindId === TELEMETRY_STORY_SOURCE_KIND).map((link) => link.resourceId),
  });
  return resolveTelemetryStoryLinks({ links, sources, editableIds });
};

/** The display-name namespace of qualified source type ids. */
export const TELEMETRY_SOURCE_TYPE_NAMES = "telemetrySourceType";

/** Display names of the qualified source type ids ("metricstream.prometheus-scrape"): the type's own label. */
export async function resolveSourceTypeNames({
  client,
}: Pick<Parameters<StoryLinkResolver["resolve"]>[0], "client">): Promise<Record<string, string>> {
  const { sourceTypes } = await client(TelemetryApi).listSourceTypes.call({});
  return Object.fromEntries(sourceTypes.map((type) => [type.id, type.displayName]));
}
