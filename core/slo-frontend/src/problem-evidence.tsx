import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/slo-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { sloBreachProblem } from "@checkstack/slo-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/** A percentage with at most 3 decimals ("99.823%"). */
function percent(value: number): string {
  return `${Number(value.toFixed(3))}%`;
}

/**
 * "SLO breached" evidence: the objective, the availability it measured and
 * how much error budget is left.
 */
export const sloBreachEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: sloBreachProblem,
  component: ({ evidence }) => (
    <FactList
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
        {
          label: "Evaluated",
          value: formatDateTime(new Date(evidence.evaluatedAt)),
        },
      ]}
    />
  ),
});
