import React from "react";
import { cn } from "../utils";

export interface MetaLineProps {
  /** In reading order. Empty entries are skipped, so an optional fact reads `cond && ...`. */
  facts: ReadonlyArray<React.ReactNode>;
  className?: string;
}

/**
 * The facts under a page title, on one line: "Critical · Started 5 min ago". A
 * dot stands between two facts on the same line only; where the line wraps
 * there is none.
 */
export function MetaLine({ facts, className }: MetaLineProps): React.ReactElement | null {
  const shown = facts.filter((fact) => fact !== undefined && fact !== null && fact !== false && fact !== "");
  if (shown.length === 0) return null;
  return (
    // Every fact brings the dot BEFORE it; the ones at the start of a line fall
    // outside the clipped edge.
    <span className="block overflow-hidden">
      <span
        className={cn(
          "-ml-4 flex flex-wrap items-center gap-y-1 text-sm text-muted-foreground",
          className,
        )}
      >
        {shown.map((fact, index) => (
          <span
            key={index}
            className="relative min-w-0 pl-4 before:absolute before:left-1.5 before:content-['·'] [overflow-wrap:anywhere]"
          >
            {fact}
          </span>
        ))}
      </span>
    </span>
  );
}
