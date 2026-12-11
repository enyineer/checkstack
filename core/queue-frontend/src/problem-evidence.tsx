import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { queueLagProblem } from "@checkstack/queue-common";

/** "Queue lag" evidence: how many jobs waited against the thresholds. */
export const queueLagEvidence = defineProblemEvidenceRenderer(queueLagProblem, ({ evidence }) => (
  <EvidenceFacts
    facts={[
      { label: "Jobs waiting", value: evidence.pending },
      { label: "Lag", value: evidence.lagSeverity === "none" ? "Below warning" : evidence.lagSeverity },
      { label: "Warning at", value: evidence.warningThreshold },
      { label: "Critical at", value: evidence.criticalThreshold },
    ]}
  />
));
