import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import {
  automationProblem,
  automationRunFailingProblem,
} from "@checkstack/automation-common";

/** "Automation failing" evidence: the failing run and its error. */
export const automationRunFailingEvidence = defineProblemEvidenceRenderer(
  automationRunFailingProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Automation", value: evidence.automationName },
        { label: "Run", value: evidence.runId },
        evidence.error ? { label: "Error", value: evidence.error } : undefined,
        evidence.triggerEventId
          ? { label: "Trigger", value: evidence.triggerEventId }
          : undefined,
      ]}
    />
  ),
);

/** "Automation problem" evidence: which automation opened it and its facts. */
export const automationProblemEvidence = defineProblemEvidenceRenderer(
  automationProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Opened by", value: evidence.automationName },
        { label: "Run", value: evidence.runId },
        ...Object.entries(evidence.facts).map(([label, value]) => ({
          label,
          value: value === null ? "-" : String(value),
        })),
      ]}
    />
  ),
);
