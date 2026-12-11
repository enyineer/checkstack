import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { metricAnomalyProblem } from "@checkstack/anomaly-common";
import { formatDateTime } from "@checkstack/ui";

/** "Metric anomaly" evidence: the field, what was seen against its baseline, since when. */
export const metricAnomalyEvidence = defineProblemEvidenceRenderer(
  metricAnomalyProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "System", value: evidence.systemName },
        { label: "Metric", value: <code className="text-xs">{evidence.fieldPath}</code> },
        { label: "Type", value: evidence.anomalyKind === "drift" ? "Trend drift" : "Spike" },
        {
          label: evidence.anomalyKind === "drift" ? "Current mean" : "Observed",
          value: evidence.observedValue,
        },
        { label: "Baseline", value: evidence.baselineMean.toFixed(2) },
        evidence.projectedChange !== null && {
          label: "Projected change",
          value: `${evidence.projectedChange >= 0 ? "+" : ""}${evidence.projectedChange.toFixed(2)}`,
        },
        { label: "Started", value: formatDateTime(new Date(evidence.startedAt)) },
      ]}
    />
  ),
);
