import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/queue-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import { queueLagProblem } from "@checkstack/queue-common";

const scope = extensionScope({ plugin: pluginMetadata });

/** "Too many waiting jobs" evidence: how many jobs waited against the thresholds. */
export const queueLagEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: queueLagProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Jobs waiting", value: evidence.pending },
        {
          label: "Level",
          value:
            evidence.lagSeverity === "none"
              ? "Fine again"
              : evidence.lagSeverity === "critical"
                ? "Critical"
                : "Warning",
        },
        { label: "Warning at", value: evidence.warningThreshold },
        { label: "Critical at", value: evidence.criticalThreshold },
      ]}
    />
  ),
});
