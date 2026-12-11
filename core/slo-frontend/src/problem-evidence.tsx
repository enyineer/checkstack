import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { sloBreachProblem } from "@checkstack/slo-common";
import { formatDateTime } from "@checkstack/ui";

/** "SLO breached" evidence: the objective and how much error budget is left. */
export const sloBreachEvidence = defineProblemEvidenceRenderer(
  sloBreachProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "System", value: evidence.systemName },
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
