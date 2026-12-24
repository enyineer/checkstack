import { defineMessages, toStoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { ProblemStoryInput } from "@checkstack/problems-common";
import {
  TRACESTREAM_STORY_NAMESPACE,
  TRACESTREAM_STORY_STREAM_KIND,
  tracestreamResource,
  pluginMetadata,
} from "@checkstack/tracestream-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline:
      "Trace stream “{stream}” recorded {count} error spans in one minute, far more than its usual {usual} a minute",
    symptom: "More error spans than usual",
    item: "Error spans",
    inStream: "in {stream}",
    factCount: "In the spiking minute",
    factUsual: "Usual per minute",
    openStream: "Open stream",
    traceStream: "Trace stream",
    linkedSystem: "Linked system",
  },
});

/** At most this many linked systems are named as places to look. */
const MAX_LINKED_SYSTEMS = 4;

function round({ value }: { value: number }): string {
  return String(Number(value.toFixed(1)));
}

/** The plain-language story of one trace error spike. Pure. */
export function traceSpikeProblemStory({
  streamId,
  streamName,
  errorSpanCount,
  threshold,
  trailingAvgPerMinute,
  systemIds,
}: {
  streamId: string;
  streamName: string;
  errorSpanCount: number;
  threshold: number;
  trailingAvgPerMinute: number;
  systemIds: readonly string[];
}): ProblemStoryInput {
  const link = {
    namespace: TRACESTREAM_STORY_NAMESPACE,
    kindId: TRACESTREAM_STORY_STREAM_KIND,
    resourceType: tracestreamResource.type,
    resourceId: streamId,
  };
  return {
    headline: toStoredText({
      ref: messages.headline,
      params: {
        stream: streamName,
        count: errorSpanCount,
        usual: round({ value: trailingAvgPerMinute }),
      },
    }),
    findings: [
      {
        id: "error-spans",
        symptom: toStoredText({ ref: messages.symptom }),
        items: [
          {
            id: "error-spans",
            label: toStoredText({ ref: messages.item }),
            context: toStoredText({ ref: messages.inStream, params: { stream: streamName } }),
            state: "failing",
            facts: [
              {
                field: toStoredText({ ref: messages.factCount }),
                value: { type: "number", value: errorSpanCount },
                expected: `under ${round({ value: threshold })}`,
                worseWhen: "higher",
              },
              {
                field: toStoredText({ ref: messages.factUsual }),
                value: { type: "number", value: Number(trailingAvgPerMinute.toFixed(1)) },
              },
            ],
          },
        ],
      },
    ],
    links: [
      { ...link, label: toStoredText({ ref: messages.traceStream }), role: "subject" },
      { ...link, label: toStoredText({ ref: messages.openStream }), role: "primary" },
      ...systemIds.slice(0, MAX_LINKED_SYSTEMS).map((systemId) =>
        catalogSystemStoryLink({
          systemId,
          role: "related",
          label: toStoredText({ ref: messages.linkedSystem }),
        }),
      ),
    ],
  };
}
