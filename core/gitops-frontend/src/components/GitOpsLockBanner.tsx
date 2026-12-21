import React from "react";
import { GitBranch, ExternalLink } from "lucide-react";
import type { Provenance } from "@checkstack/gitops-common";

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
    <div className="flex items-center gap-3 p-3 rounded-lg border border-border-strong bg-surface text-sm">
      <GitBranch className="w-5 h-5 text-primary shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="font-medium text-foreground">
          {fromBackstage
            ? `Imported from Backstage${entityName ? `: ${entityName}` : ""}`
            : "Managed in Git"}
        </span>
        <span className="text-muted-foreground ml-1">
          {fromBackstage ? "- edits here are disabled. Change it in Backstage." : "- edits here are disabled. Change it in the Git repository."}
        </span>
        {location === undefined ? undefined : provenance.sourceUrl ? (
          <a
            href={provenance.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-xs text-primary hover:underline mt-0.5 flex items-center gap-1"
          >
            <span className="truncate">
              {location}
            </span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        ) : (
          <div className="text-xs text-muted-foreground mt-0.5 truncate">
            {location}
          </div>
        )}
      </div>
    </div>
  );
};
