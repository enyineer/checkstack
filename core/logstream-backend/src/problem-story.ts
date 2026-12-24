import { defineMessages, toStoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { ProblemStoryInput } from "@checkstack/problems-common";
import {
  LOGSTREAM_STORY_NAMESPACE,
  LOGSTREAM_STORY_STREAM_KIND,
  logstreamResource,
  pluginMetadata,
} from "@checkstack/logstream-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline:
      "Log stream “{stream}” logged {count} error lines in one minute, far more than its usual {usual} a minute",
    symptom: "More error lines than usual",
    item: "Error and fatal lines",
    inStream: "in {stream}",
    factCount: "In the spiking minute",
    factUsual: "Usual per minute",
    openStream: "Open stream",
    logStream: "Log stream",
    linkedSystem: "Linked system",
  },
});

/** At most this many linked systems are named as places to look. */
const MAX_LINKED_SYSTEMS = 4;

function round({ value }: { value: number }): string {
  return String(Number(value.toFixed(1)));
}

/** The plain-language story of one log error spike. Pure. */
export function logSpikeProblemStory({
  streamId,
  streamName,
  errorFatalCount,
  threshold,
  trailingAvgPerMinute,
  linkedSystemIds,
}: {
  streamId: string;
  streamName: string;
  errorFatalCount: number;
  threshold: number;
  trailingAvgPerMinute: number;
  linkedSystemIds: readonly string[];
}): ProblemStoryInput {
  const link = {
    namespace: LOGSTREAM_STORY_NAMESPACE,
    kindId: LOGSTREAM_STORY_STREAM_KIND,
    resourceType: logstreamResource.type,
    resourceId: streamId,
  };
  return {
    headline: toStoredText({
      ref: messages.headline,
      params: {
        stream: streamName,
        count: errorFatalCount,
        usual: round({ value: trailingAvgPerMinute }),
      },
    }),
    findings: [
      {
        id: "error-lines",
        symptom: toStoredText({ ref: messages.symptom }),
        items: [
          {
            id: "error-lines",
            label: toStoredText({ ref: messages.item }),
            context: toStoredText({ ref: messages.inStream, params: { stream: streamName } }),
            state: "failing",
            facts: [
              {
                field: toStoredText({ ref: messages.factCount }),
                value: { type: "number", value: errorFatalCount },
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
      { ...link, label: toStoredText({ ref: messages.logStream }), role: "subject" },
      { ...link, label: toStoredText({ ref: messages.openStream }), role: "primary" },
      ...linkedSystemIds.slice(0, MAX_LINKED_SYSTEMS).map((systemId) =>
        catalogSystemStoryLink({
          systemId,
          role: "related",
          label: toStoredText({ ref: messages.linkedSystem }),
        }),
      ),
    ],
  };
}
