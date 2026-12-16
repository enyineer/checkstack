import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import { gitopsSyncFailingProblem } from "@checkstack/gitops-common";

/** "GitOps sync failing" evidence: which provider and why it could not sync. */
export const gitopsSyncFailingEvidence = defineProblemEvidenceRenderer(
  gitopsSyncFailingProblem,
  ({ evidence }) => (
    <FactList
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
