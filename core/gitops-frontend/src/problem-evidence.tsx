import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { EvidenceFacts } from "@checkstack/problems-frontend";
import { gitopsSyncFailingProblem } from "@checkstack/gitops-common";

/** "GitOps sync failing" evidence: which provider and why it could not sync. */
export const gitopsSyncFailingEvidence = defineProblemEvidenceRenderer(
  gitopsSyncFailingProblem,
  ({ evidence }) => (
    <EvidenceFacts
      facts={[
        { label: "Provider", value: evidence.providerType },
        { label: "Repository", value: evidence.target },
        { label: "Sync interval", value: `${Math.round(evidence.syncIntervalSeconds / 60)} min` },
        evidence.lastSyncError !== null && {
          label: "Error",
          value: <code className="text-xs">{evidence.lastSyncError}</code>,
        },
      ]}
    />
  ),
);
