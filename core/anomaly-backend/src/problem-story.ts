import { defineMessages, toStoredText, type StoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import {
  ANOMALY_STORY_NAMESPACE,
  ANOMALY_STORY_RESOURCE_TYPE,
  ANOMALY_STORY_SYSTEM_FEED_KIND,
  anomalyDirectionWord,
  formatAnomalyValue,
  parseFieldPath,
  pluginMetadata,
} from "@checkstack/anomaly-common";
import type { ProblemStoryInput } from "@checkstack/problems-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    spikeAbove: "{metric} on {system} is above normal ({observed}, usually {baseline})",
    spikeBelow: "{metric} on {system} is below normal ({observed}, usually {baseline})",
    spikeUnusual: "{metric} on {system} is unusual (now {observed})",
    driftUp: "{metric} on {system} is drifting up (now {observed}, usually {baseline})",
    driftDown: "{metric} on {system} is drifting down (now {observed}, usually {baseline})",
    driftUnusual: "{metric} on {system} is drifting away from normal (now {observed})",
    recovered: "{metric} on {system} is back to normal",
    accepted: "The new level of {metric} on {system} was accepted as normal",
    symptomSpike: "Outside its normal range",
    symptomDrift: "Trending away from normal",
    metric: "{metric}",
    onSystem: "on {system}",
    factNow: "Now",
    factNormal: "Usually",
    factProjected: "Projected change",
    openFeed: "Open anomalies",
  },
});

/** What the story builder needs of one anomaly edge. */
export interface AnomalyStoryInput {
  anomalyKind: "spike" | "drift";
  systemId: string;
  systemName: string;
  fieldPath: string;
  observedValue: string | boolean | number;
  baselineMean: number;
  projectedChange: number | null;
  /** `bad`: the anomaly is present; `recovered`: it ended; `accepted`: a person accepted the new level. */
  outcome: "bad" | "recovered" | "accepted";
}

/** The plain-language story of one anomaly edge. Pure. */
export function anomalyProblemStory({
  anomalyKind,
  systemId,
  systemName,
  fieldPath,
  observedValue,
  baselineMean,
  projectedChange,
  outcome,
}: AnomalyStoryInput): ProblemStoryInput {
  const { label: metric } = parseFieldPath(fieldPath);
  const observed = formatAnomalyValue({ fieldPath, value: observedValue });
  const baseline = formatAnomalyValue({ fieldPath, value: baselineMean });
  const direction = anomalyDirectionWord({ observed: observedValue, baseline: baselineMean });
  const drift = anomalyKind === "drift";
  const params = { metric, system: systemName, observed, baseline };
  const headlineRef =
    outcome === "recovered"
      ? messages.recovered
      : outcome === "accepted"
        ? messages.accepted
        : drift
          ? direction === "above"
            ? messages.driftUp
            : direction === "below"
              ? messages.driftDown
              : messages.driftUnusual
          : direction === "above"
            ? messages.spikeAbove
            : direction === "below"
              ? messages.spikeBelow
              : messages.spikeUnusual;
  const facts: Array<{ field: StoredText; value: string; expected?: string }> = [
    { field: toStoredText({ ref: messages.factNow }), value: observed },
    { field: toStoredText({ ref: messages.factNormal }), value: baseline },
  ];
  if (drift && projectedChange !== null) {
    facts.push({
      field: toStoredText({ ref: messages.factProjected }),
      value: `${projectedChange >= 0 ? "+" : ""}${Number(projectedChange.toFixed(2))}`,
    });
  }
  return {
    headline: toStoredText({ ref: headlineRef, params }),
    findings: [
      {
        // One group per anomaly kind, one item per metric: the same on every report.
        id: anomalyKind,
        symptom: toStoredText({ ref: drift ? messages.symptomDrift : messages.symptomSpike }),
        items: [
          {
            id: fieldPath,
            label: toStoredText({ ref: messages.metric, params: { metric } }),
            context: toStoredText({ ref: messages.onSystem, params: { system: systemName } }),
            state: outcome === "bad" ? "failing" : "ok",
            facts,
          },
        ],
      },
    ],
    links: [
      catalogSystemStoryLink({ systemId, role: "subject" }),
      {
        namespace: ANOMALY_STORY_NAMESPACE,
        kindId: ANOMALY_STORY_SYSTEM_FEED_KIND,
        label: toStoredText({ ref: messages.openFeed }),
        resourceType: ANOMALY_STORY_RESOURCE_TYPE,
        resourceId: systemId,
        role: "primary",
      },
    ],
  };
}
