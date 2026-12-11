import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { satelliteOfflineProblem } from "@checkstack/satellite-common";
import { formatDateTime } from "@checkstack/ui";

/** "Satellite offline" evidence: which satellite and when it was last heard from. */
export const satelliteOfflineEvidence = defineProblemEvidenceRenderer(
  satelliteOfflineProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Satellite", value: evidence.satelliteName },
        { label: "Region", value: evidence.region },
        {
          label: "Last heartbeat",
          value: evidence.lastHeartbeatAt
            ? formatDateTime(new Date(evidence.lastHeartbeatAt))
            : "Never",
        },
      ]}
    />
  ),
);
