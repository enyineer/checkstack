import { defineMessages, toStoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { ProblemStoryInput, StoryFactInput } from "@checkstack/problems-common";
import {
  METRICSTREAM_STORY_NAMESPACE,
  METRICSTREAM_STORY_STREAM_KIND,
  metricstreamResource,
  pluginMetadata,
} from "@checkstack/metricstream-common";
import {
  TELEMETRY_STORY_NAMESPACE,
  TELEMETRY_STORY_SOURCE_KIND,
  telemetrySourceResource,
} from "@checkstack/telemetry-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    failing:
      "Scrape target “{source}” failed {count} times in a row, so metric stream “{stream}” gets no data",
    recovered: "Scrape target “{source}” is scraping again, so metric stream “{stream}” gets data",
    symptom: "Scrape target is failing",
    symptomRecovered: "Scrape target works again",
    target: "{source}",
    feeds: "feeds {stream}",
    factFailures: "Failed scrapes in a row",
    factLastError: "Last error",
    openStream: "Open stream",
    metricStream: "Metric stream",
    scrapeTarget: "Scrape target",
    linkedSystem: "Linked system",
  },
});

/** At most this many linked systems are named as places to look. */
const MAX_LINKED_SYSTEMS = 4;

/** A fact value is capped at 200 characters by the platform. */
const MAX_FACT_CHARS = 200;

function clip({ text }: { text: string }): string {
  return text.length > MAX_FACT_CHARS ? `${text.slice(0, MAX_FACT_CHARS - 1)}…` : text;
}

/** The plain-language story of one scrape-health edge. Pure. */
export function scrapeProblemStory({
  streamId,
  streamName,
  sourceId,
  sourceName,
  failing,
  consecutiveFailures,
  lastError,
  systemIds,
}: {
  streamId: string;
  streamName: string;
  sourceId: string;
  sourceName: string;
  failing: boolean;
  consecutiveFailures: number;
  lastError: string | null;
  systemIds: readonly string[];
}): ProblemStoryInput {
  const params = { source: sourceName, stream: streamName, count: consecutiveFailures };
  const streamLink = {
    namespace: METRICSTREAM_STORY_NAMESPACE,
    kindId: METRICSTREAM_STORY_STREAM_KIND,
    resourceType: metricstreamResource.type,
    resourceId: streamId,
  };
  const facts: StoryFactInput[] = [
    {
      field: toStoredText({ ref: messages.factFailures }),
      value: { type: "number", value: failing ? consecutiveFailures : 0 },
    },
  ];
  if (lastError) {
    facts.push({
      field: toStoredText({ ref: messages.factLastError }),
      value: clip({ text: lastError }),
    });
  }
  return {
    headline: toStoredText({ ref: failing ? messages.failing : messages.recovered, params }),
    findings: [
      {
        id: "scrape",
        symptom: toStoredText({ ref: failing ? messages.symptom : messages.symptomRecovered }),
        items: [
          {
            id: sourceId,
            label: toStoredText({ ref: messages.target, params: { source: sourceName } }),
            context: toStoredText({ ref: messages.feeds, params: { stream: streamName } }),
            state: failing ? "failing" : "ok",
            facts,
          },
        ],
      },
    ],
    links: [
      { ...streamLink, label: toStoredText({ ref: messages.metricStream }), role: "subject" },
      { ...streamLink, label: toStoredText({ ref: messages.openStream }), role: "primary" },
      {
        namespace: TELEMETRY_STORY_NAMESPACE,
        kindId: TELEMETRY_STORY_SOURCE_KIND,
        label: toStoredText({ ref: messages.scrapeTarget }),
        resourceType: telemetrySourceResource.type,
        resourceId: sourceId,
        role: "related",
      },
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
