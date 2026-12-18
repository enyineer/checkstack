import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/gitops-common";
import { defineProblemEvidenceRenderer } from "@checkstack/problems-common";
import { FactList } from "@checkstack/ui";
import { gitopsSyncFailingProblem } from "@checkstack/gitops-common";

const scope = extensionScope(pluginMetadata);

/** "GitOps sync failing" evidence: which provider and why it could not sync. */
export const gitopsSyncFailingEvidence = defineProblemEvidenceRenderer({
  scope,
  kind: gitopsSyncFailingProblem,
  component: ({ evidence }) => (
    <FactList
      facts={[
        { label: "Provider", value: evidence.providerType },
        { label: "Repository", value: evidence.target },
        {
          label: "Sync interval",
          value: `${Math.round(evidence.syncIntervalSeconds / 60)} min`,
        },
        evidence.lastSyncError !== null && {
          label: "Error",
          value: <code className="text-xs">{evidence.lastSyncError}</code>,
        },
      ]}
    />
  ),
});
