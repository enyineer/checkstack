import React from "react";
import { GitBranch, ExternalLink } from "lucide-react";
import { GIT_MANAGED_LABEL, type Provenance } from "@checkstack/gitops-common";
import { Panel, linkClass, cn, touchTargetHeight } from "@checkstack/ui";

interface GitOpsLockBannerProps {
  provenance: Provenance;
}

/**
 * Banner displayed on entity detail pages when the entity is managed by GitOps.
 * Informs the user that manual edits are disabled and shows the Git source.
 */
export const GitOpsLockBanner: React.FC<GitOpsLockBannerProps> = ({
  provenance,
}) => {
  const fromBackstage = /^backstage/i.test(provenance.repository);
  // `component:default/ledger-service` reads as its own name, never as a ref.
  const entityName = /^[A-Za-z]+:[^/]+\/(?<name>.+)$/.exec(provenance.filePath)
    ?.groups?.name;
  const location = fromBackstage
    ? undefined
    : `${provenance.repository}/${provenance.filePath}`;
  return (
    <Panel className="flex items-center gap-3 text-sm">
      <GitBranch className="w-5 h-5 text-primary shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-medium text-foreground">
          {fromBackstage
            ? `Imported from Backstage${entityName ? `: ${entityName}` : ""}`
            : GIT_MANAGED_LABEL}
        </span>
        <span className="text-muted-foreground ml-2">
          {fromBackstage ? "Change it in Backstage." : "Change it in the repository."}
        </span>
        {location !== undefined && (
          <div className="mt-0.5 [overflow-wrap:anywhere] text-xs text-muted-foreground">{location}</div>
        )}
        {provenance.sourceUrl && (
          <a
            href={provenance.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className={cn(linkClass, touchTargetHeight, "mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium")}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            {fromBackstage ? "Open in Backstage" : "Open the file"}
          </a>
        )}
      </div>
    </Panel>
  );
};
