import { extensionScope } from "@checkstack/frontend-api";
import { parseFieldPath, pluginMetadata } from "@checkstack/anomaly-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { metricAnomalyProblem } from "@checkstack/anomaly-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Metric anomaly" evidence: the field, what was seen against its baseline, since when. */
export const metricAnomalyEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: metricAnomalyProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "System", value: evidence.systemName },
        // The metric's human name ("Response time"), never the raw collector path.
        { label: "Metric", value: parseFieldPath(evidence.fieldPath).label },
        {
          label: "Type",
          value: evidence.anomalyKind === "drift" ? "Trend drift" : "Spike",
        },
        {
          label: evidence.anomalyKind === "drift" ? "Current mean" : "Observed",
          value: evidence.observedValue,
        },
        { label: "Baseline", value: evidence.baselineMean.toFixed(2) },
        evidence.projectedChange !== null && {
          label: "Projected change",
          value: `${evidence.projectedChange >= 0 ? "+" : ""}${evidence.projectedChange.toFixed(2)}`,
        },
        {
          label: "Started",
          value: formatDateTime(new Date(evidence.startedAt)),
        },
      ]}
    />
  ),
});
