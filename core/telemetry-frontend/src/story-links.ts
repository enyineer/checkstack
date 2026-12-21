import {
  TELEMETRY_STORY_SOURCE_KIND,
  TelemetryApi,
} from "@checkstack/telemetry-common";
import { storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";
import { sourceEditHref } from "./lib/source-editor.logic";

/**
 * Resolves `telemetry` story links to sources. `sources` is the list the
 * viewer may read (the API filters it), so a source they cannot read, or that
 * is gone, resolves to null and the link is hidden. Pure given the list.
 */
export function resolveTelemetryStoryLinks({
  links,
  sources,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  sources: ReadonlyArray<{ id: string; name: string }>;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  const byId = new Map(sources.map((source) => [source.id, source]));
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

export const resolveTelemetryLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const { sources } = await client(TelemetryApi).listSources.call({});
  return resolveTelemetryStoryLinks({ links, sources });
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
