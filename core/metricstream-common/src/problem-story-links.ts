import { defineMessages, toStoredText, type StoredText } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { metricstreamResourceTypes } from "./access";

/** The story-link namespace of the metricstream plugin ("metricstream"), resolved by its frontend. */
export const METRICSTREAM_STORY_NAMESPACE = "metricstream";

/** The `kindId` of a story link to one metric stream (`resourceId` is the stream id). */
export const METRICSTREAM_STORY_STREAM_KIND = "stream";

const storyMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    openStream: "Open stream",
  },
});

/**
 * A story link to one metric stream, for a problem story (a health check that reads
 * the stream names it as the place to look). The frontend resolves its current
 * name and page and hides it when the viewer may not read the stream.
 */
export function metricstreamStreamStoryLink({
  streamId,
  role = "related",
  label,
}: {
  streamId: string;
  role?: "primary" | "related";
  /** Defaults to "Open stream". */
  label?: StoredText;
}): {
  namespace: string;
  kindId: string;
  label: StoredText;
  resourceType: string;
  resourceId: string;
  role: "primary" | "related";
} {
  return {
    namespace: METRICSTREAM_STORY_NAMESPACE,
    kindId: METRICSTREAM_STORY_STREAM_KIND,
    label: label ?? toStoredText({ ref: storyMessages.openStream }),
    resourceType: metricstreamResourceTypes.stream,
    resourceId: streamId,
    role,
  };
}
