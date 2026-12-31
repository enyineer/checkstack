import { resolveRoute } from "@checkstack/common";
import {
  TRACESTREAM_STORY_STREAM_KIND,
  TracestreamApi,
  tracestreamRoutes,
} from "@checkstack/tracestream-common";
import { storyLinkKey, type StoryLinkResolver } from "@checkstack/problems-common";

/**
 * Resolves `tracestream` story links to streams. `streams` is the list the
 * viewer may read (the API filters it), so a stream they cannot read, or that
 * is gone, resolves to null and the link is hidden. Pure given the list.
 */
export function resolveTraceStreamStoryLinks({
  links,
  streams,
}: {
  links: ReadonlyArray<{ kindId: string; resourceType: string; resourceId: string }>;
  streams: ReadonlyArray<{ id: string; name: string }>;
}): Awaited<ReturnType<StoryLinkResolver["resolve"]>> {
  const byId = new Map(streams.map((stream) => [stream.id, stream]));
  return Object.fromEntries(
    links.map((link) => {
      const stream =
        link.kindId === TRACESTREAM_STORY_STREAM_KIND ? byId.get(link.resourceId) : undefined;
      return [
        storyLinkKey(link),
        stream
          ? {
              name: stream.name,
              href: resolveRoute(tracestreamRoutes.routes.detail, { streamId: stream.id }),
            }
          : null,
      ];
    }),
  );
}

export const resolveTraceStreamLinks: StoryLinkResolver["resolve"] = async ({ links, client }) => {
  const { streams } = await client(TracestreamApi).listStreams.call({});
  return resolveTraceStreamStoryLinks({ links, streams });
};
