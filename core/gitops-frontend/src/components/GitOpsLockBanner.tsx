import React from "react";
import { GitBranch, ExternalLink } from "lucide-react";
import type { Provenance } from "@checkstack/gitops-common";
import { Panel, linkClass, cn, touchTargetHeight } from "@checkstack/ui";
import { provenanceOrigin } from "./provenance-origin.logic";

interface GitOpsLockBannerProps {
  provenance: Provenance;
}

/**
 * Banner displayed on entity detail pages when the entity is managed by GitOps.
 * Informs the user that manual edits are disabled and shows its source.
 */
export const GitOpsLockBanner: React.FC<GitOpsLockBannerProps> = ({
  provenance,
}) => {
  const { title, hint, linkText, location, notice } = provenanceOrigin({
    provenance,
  });
  return (
    <Panel className="flex items-center gap-3 text-sm">
      <GitBranch className="w-5 h-5 text-primary shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-medium text-foreground">
          {title}
        </span>
        <span className="text-muted-foreground ml-2">
          {hint}
        </span>
        {notice !== undefined && (
          <div className="mt-0.5 text-xs text-warning">{notice}</div>
        )}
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
            {linkText}
          </a>
        )}
      </div>
    </Panel>
  );
};
