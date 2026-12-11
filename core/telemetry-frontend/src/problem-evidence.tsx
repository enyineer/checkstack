import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { telemetrySourceFailingProblem } from "@checkstack/telemetry-common";

/** "Telemetry source failing" evidence: which source, how often it failed, why. */
export const telemetrySourceFailingEvidence = defineProblemEvidenceRenderer(
  telemetrySourceFailingProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Source", value: evidence.sourceName },
        { label: "Type", value: evidence.sourceTypeId },
        { label: "Failed runs in a row", value: evidence.consecutiveFailures },
        evidence.lastError !== null && {
          label: "Last error",
          value: <code className="text-xs">{evidence.lastError}</code>,
        },
      ]}
    />
  ),
);
