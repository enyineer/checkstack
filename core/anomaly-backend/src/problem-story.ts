import { defineMessages, toStoredText } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import {
  ANOMALY_STORY_NAMESPACE,
  ANOMALY_STORY_RESOURCE_TYPE,
  ANOMALY_STORY_SYSTEM_FEED_KIND,
  anomalyDirectionWord,
  fieldUnitOf,
  formatAnomalyValue,
  parseFieldPath,
  pluginMetadata,
  roundAnomalyValue,
} from "@checkstack/anomaly-common";
import type { FactValue, ProblemStoryInput, StoryFactInput } from "@checkstack/problems-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    spikeAbove: "{metric} on {system} is above normal ({observed}, usually {usual})",
    spikeBelow: "{metric} on {system} is below normal ({observed}, usually {usual})",
    spikeUnusual: "{metric} on {system} is unusual (now {observed})",
    driftUp: "{metric} on {system} is drifting up (now {observed}, usually {usual})",
    driftDown: "{metric} on {system} is drifting down (now {observed}, usually {usual})",
    driftUnusual: "{metric} on {system} is drifting away from normal (now {observed})",
    recovered: "{metric} on {system} is back to normal",
    accepted: "The new level of {metric} on {system} was accepted as normal",
    unwatched: "Anomaly detection was turned off for {metric} on {system}",
    symptomSpike: "Outside its normal range",
    symptomDrift: "Trending away from normal",
    symptomRecovered: "Back in its normal range",
    symptomAccepted: "New level accepted as normal",
    symptomUnwatched: "Not watched anymore",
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
  /** `bad`: the anomaly is present; `recovered`: it ended; `accepted`: a person accepted the new level; `unwatched`: detection was turned off. */
  outcome: "bad" | "recovered" | "accepted" | "unwatched";
}

/** An anomaly's value with its unit; a value that is no number stays text. */
function anomalyValue({
  fieldPath,
  value,
}: {
  fieldPath: string;
  value: string | boolean | number;
}): FactValue {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return formatAnomalyValue({ fieldPath, value });
  }
  const unit = fieldUnitOf({ fieldPath });
  return { type: "number", value: roundAnomalyValue({ value }), ...(unit ? { unit } : {}) };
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
  const unit = fieldUnitOf({ fieldPath });
  const params = { metric, system: systemName, observed, usual: baseline };
  const headlineRef =
    outcome === "recovered"
      ? messages.recovered
      : outcome === "accepted"
        ? messages.accepted
        : outcome === "unwatched"
          ? messages.unwatched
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
  // Farther from normal is worse, on whichever side it is.
  const worseWhen = direction === "above" ? "higher" : direction === "below" ? "lower" : undefined;
  const symptomRef =
    outcome === "recovered"
      ? messages.symptomRecovered
      : outcome === "accepted"
        ? messages.symptomAccepted
        : outcome === "unwatched"
          ? messages.symptomUnwatched
        : drift
          ? messages.symptomDrift
          : messages.symptomSpike;
  const facts: StoryFactInput[] = [
    { field: toStoredText({ ref: messages.factNow }), value: anomalyValue({ fieldPath, value: observedValue }), ...(worseWhen && { worseWhen }) },
    { field: toStoredText({ ref: messages.factNormal }), value: anomalyValue({ fieldPath, value: baselineMean }) },
  ];
  if (drift && projectedChange !== null) {
    facts.push({
      field: toStoredText({ ref: messages.factProjected }),
      value: {
        type: "number",
        value: Number(projectedChange.toFixed(2)),
        signed: true,
        ...(unit ? { unit } : {}),
      },
    });
  }
  return {
    headline: toStoredText({ ref: headlineRef, params }),
    findings: [
      {
        // One group per anomaly kind, one item per metric: the same on every report.
        id: anomalyKind,
        symptom: toStoredText({ ref: symptomRef }),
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
