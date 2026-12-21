import React from "react";
import { cn, Tooltip } from "@checkstack/ui";
import { toCapabilityBadges } from "../lib/capabilities";
import { useCapabilityDescriptions } from "../lib/useCapabilityDescriptions";

export interface CapabilityBadgesProps {
  /** The satellite's advertised capability ids. */
  capabilities: string[];
  /**
   * When there are no capabilities, render a muted placeholder instead of
   * nothing. Defaults to true; pass false where the caller supplies its own
   * empty affordance.
   */
  showEmpty?: boolean;
  className?: string;
}

/**
 * Compact, wrapping row of capability tags for the satellite list and mobile
 * card. Known capabilities carry a Tooltip explainer (accessible, keyboard
 * focusable); unrecognised ids render as a dashed outline tag so version skew
 * degrades gracefully. Purely presentational - the id -> label/description
 * mapping lives in `../lib/capabilities`.
 */
export const CapabilityBadges: React.FC<CapabilityBadgesProps> = ({
  capabilities,
  showEmpty = true,
  className,
}) => {
  const described = useCapabilityDescriptions();
  const badges = toCapabilityBadges({ capabilities, described });

  if (badges.length === 0) {
    if (!showEmpty) return null;
    return (
      <span className={cn("text-xs text-muted-foreground", className)}>
        No extra features reported
      </span>
    );
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {badges.map((badge) => {
        const pill = (
          <span
            className={cn(
              "inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium",
              badge.known
                ? "border-border bg-surface-inset text-foreground"
                : "border-dashed border-border text-muted-foreground",
            )}
          >
            {badge.label}
          </span>
        );

        return badge.description ? (
          <Tooltip key={badge.id} content={badge.description}>
            {pill}
          </Tooltip>
        ) : (
          <React.Fragment key={badge.id}>{pill}</React.Fragment>
        );
      })}
    </div>
  );
};
