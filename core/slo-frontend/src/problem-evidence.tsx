import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { sloBreachProblem } from "@checkstack/slo-common";
import { formatDateTime } from "@checkstack/ui";

/** A percentage with at most 3 decimals ("99.823%"). */
function percent(value: number): string {
  return `${Number(value.toFixed(3))}%`;
}

/**
 * "SLO breached" evidence: the objective, the availability it measured and
 * how much error budget is left.
 */
export const sloBreachEvidence = defineProblemEvidenceRenderer(
  sloBreachProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "System", value: evidence.systemName },
        ...(evidence.availability === undefined
          ? []
          : [{ label: "Availability", value: percent(evidence.availability) }]),
        { label: "Target", value: `${evidence.target}%` },
        { label: "Window", value: `${evidence.windowDays} days` },
        {
          label: "Error budget left",
          value: `${Number(evidence.budgetRemainingPercent.toFixed(2))}%`,
        },
        { label: "Evaluated", value: formatDateTime(new Date(evidence.evaluatedAt)) },
      ]}
    />
  ),
);
