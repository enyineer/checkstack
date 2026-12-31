import { extensionScope } from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import {
  formatAvailability,
  pluginMetadata,
  sloDowntimeLeftPercent,
} from "@checkstack/slo-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { sloBreachProblem } from "@checkstack/slo-common";
import { FactList, formatDateTime } from "@checkstack/ui";

const scope = extensionScope({ plugin: pluginMetadata });

/**
 * "SLO missed" evidence: what was measured, how often it was healthy and how
 * much of the allowed downtime is left.
 */
export const sloBreachEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: sloBreachProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "System", value: evidence.systemName },
        ...(evidence.checkName === undefined
          ? []
          : [{ label: "Measured by", value: evidence.checkName }]),
        ...(evidence.availability === undefined
          ? []
          : [{
                label: "Up",
                value: `${formatAvailability({ value: evidence.availability, target: evidence.target })}%`,
              }]),
        { label: "Target", value: `${evidence.target}%` },
        {
          label: "Period",
          value: countLabel({ count: evidence.windowDays, singular: "day" }),
        },
        {
          label: "Downtime left",
          value: `${sloDowntimeLeftPercent({ remainingPercent: evidence.budgetRemainingPercent })}%`,
        },
        {
          label: "Measured at",
          value: formatDateTime(new Date(evidence.evaluatedAt)),
        },
      ]}
    />
  ),
});
