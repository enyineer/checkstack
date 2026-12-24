import { extensionScope } from "@checkstack/frontend-api";
import { formatAnomalyValue, parseFieldPath, pluginMetadata } from "@checkstack/anomaly-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { metricAnomalyProblem } from "@checkstack/anomaly-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Metric anomaly" evidence: the field, what was seen against what is usual, since when. */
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
          value: evidence.anomalyKind === "drift" ? "Slow change" : "Sudden change",
        },
        {
          label: evidence.anomalyKind === "drift" ? "Now, on average" : "Value",
          value: formatAnomalyValue({
            fieldPath: evidence.fieldPath,
            value: evidence.observedValue,
          }),
        },
        {
          label: "Usually",
          value: formatAnomalyValue({
            fieldPath: evidence.fieldPath,
            value: evidence.baselineMean,
          }),
        },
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
