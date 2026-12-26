import React from "react";
import { GitBranch, ExternalLink } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  IconButton,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import type { Provenance } from "@checkstack/gitops-common";
import { provenanceOrigin } from "./provenance-origin.logic";

interface GitOpsSourceBadgeProps {
  provenance: Provenance;
  iconClassName?: string;
}

/**
 * Badge that signals an entity is GitOps-managed and, on click, surfaces the
 * source repository, file path, and (when derivable) an "Open the file" link. Used on catalog cards alongside disabled controls so users can
 * jump straight to the file that owns the entity.
 */
export const GitOpsSourceBadge: React.FC<GitOpsSourceBadgeProps> = ({
  provenance,
  iconClassName,
}) => {
  const { repository, filePath, sourceUrl } = provenance;
  const { fromBackstage, title, hint, linkText } = provenanceOrigin({ provenance });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton
          size="xs"
          label={`${title}. ${fromBackstage ? "Show where it comes from" : "Show the file"}`}
          className="shrink-0"
          icon={<GitBranch className={iconClassName ?? "w-4 h-4 text-primary"} />}
        />
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3 space-y-2 text-sm">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <GitBranch className="w-4 h-4 text-primary shrink-0" />
          {title}
        </div>
        {!fromBackstage && (
          <div className="space-y-1 text-xs">
            <div>
              <div className="text-muted-foreground">Repository</div>
              <div className="font-mono text-foreground [overflow-wrap:anywhere]">
                {repository}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">File</div>
              <div className="font-mono text-foreground [overflow-wrap:anywhere]">
                {filePath}
              </div>
            </div>
          </div>
        )}
        {sourceUrl ? (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className={cn(standaloneLinkClass, "inline-flex items-center gap-1.5 text-xs font-medium")}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {linkText}
          </a>
        ) : (
          <p className="text-xs text-muted-foreground">
            {hint}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};
