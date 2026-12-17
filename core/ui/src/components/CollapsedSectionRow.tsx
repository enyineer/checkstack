import React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";

export interface CollapsedSectionRowProps {
  /** The section's short label ("Reliability"). */
  title: string;
  /** What the section would say, in a few words ("1 SLO at risk"). */
  summary?: React.ReactNode;
  /** The user asked to see the whole section. */
  onExpand: () => void;
  className?: string;
}

/**
 * The ONE-LINE form of a collapsible Home section ({@link SectionCard}'s
 * folded form, `data-section-frame="collapsed"`): its title, a short summary
 * the section computes itself, and an expand chevron. The whole row is the
 * button. Opaque (`bg-card`) so it reads on any page backdrop; with
 * `isLowPower` it has no transitions.
 */
export const CollapsedSectionRow: React.FC<CollapsedSectionRowProps> = ({
  title,
  summary,
  onExpand,
  className,
}) => {
  const { isLowPower } = usePerformance();
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-expanded={false}
      data-section-frame="collapsed"
      className={cn(
        // The same footprint as a {@link SectionCard} header, so a section
        // folding and unfolding changes only its body.
        "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-left text-sm hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !isLowPower && "transition-colors",
        className,
      )}
    >
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">Expand </span>
      <span className="shrink-0 font-semibold text-foreground">{title}</span>
      {summary !== undefined && summary !== null && (
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {summary}
        </span>
      )}
    </button>
  );
};
