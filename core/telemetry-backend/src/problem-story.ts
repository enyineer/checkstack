import { defineMessages, toStoredText } from "@checkstack/common";
import type { ProblemStoryInput, StoryFactInput } from "@checkstack/problems-common";
import {
  TELEMETRY_SOURCE_FAILING_THRESHOLD,
  TELEMETRY_STORY_NAMESPACE,
  TELEMETRY_STORY_SOURCE_KIND,
  pluginMetadata,
  telemetrySourceResource,
} from "@checkstack/telemetry-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    failing: "Telemetry source “{source}” failed {count} runs in a row, so no data comes in from it",
    recovered: "Telemetry source “{source}” is running again",
    symptom: "Runs keep failing",
    symptomRecovered: "Runs succeed again",
    source: "{source}",
    ofType: "{type} source",
    factFailures: "Failed runs in a row",
    factLastError: "Last error",
    telemetrySource: "Telemetry source",
    openSource: "Open source",
  },
});

/** A fact value is capped at 200 characters by the platform. */
const MAX_FACT_CHARS = 200;

function clip({ text }: { text: string }): string {
  return text.length > MAX_FACT_CHARS ? `${text.slice(0, MAX_FACT_CHARS - 1)}…` : text;
}

/** The plain-language story of one source-health edge. Pure. */
export function telemetrySourceProblemStory({
  sourceId,
  sourceName,
  sourceTypeName,
  failing,
  consecutiveFailures,
  lastError,
}: {
  sourceId: string;
  sourceName: string;
  /** The source type's display name ("Prometheus scrape"), or null when its plugin is gone. */
  sourceTypeName: string | null;
  failing: boolean;
  consecutiveFailures: number;
  lastError: string | null;
}): ProblemStoryInput {
  const link = {
    namespace: TELEMETRY_STORY_NAMESPACE,
    kindId: TELEMETRY_STORY_SOURCE_KIND,
    resourceType: telemetrySourceResource.type,
    resourceId: sourceId,
  };
  const facts: StoryFactInput[] = [
    {
      field: toStoredText({ ref: messages.factFailures }),
      value: { type: "number", value: failing ? consecutiveFailures : 0 },
      expected: `under ${TELEMETRY_SOURCE_FAILING_THRESHOLD}`,
    },
  ];
  if (lastError) {
    facts.push({
      field: toStoredText({ ref: messages.factLastError }),
      value: clip({ text: lastError }),
    });
  }
  return {
    headline: toStoredText({
      ref: failing ? messages.failing : messages.recovered,
      params: { source: sourceName, count: consecutiveFailures },
    }),
    findings: [
      {
        id: "runs",
        symptom: toStoredText({ ref: failing ? messages.symptom : messages.symptomRecovered }),
        items: [
          {
            id: sourceId,
            label: toStoredText({ ref: messages.source, params: { source: sourceName } }),
            ...(sourceTypeName
              ? { context: toStoredText({ ref: messages.ofType, params: { type: sourceTypeName } }) }
              : {}),
            state: failing ? "failing" : "ok",
            facts,
          },
        ],
      },
    ],
    links: [
      { ...link, label: toStoredText({ ref: messages.telemetrySource }), role: "subject" },
      { ...link, label: toStoredText({ ref: messages.openSource }), role: "primary" },
    ],
  };
}
