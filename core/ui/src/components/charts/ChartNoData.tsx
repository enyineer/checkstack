import React from "react";
import { cn } from "../../utils";

/**
 * The one "No data" box of the chart kit. A chart is never an empty area: it
 * shows its data or this.
 */
export const ChartNoData: React.FC<{
  /** What the chart would show; read out as "<label>: no data". */
  ariaLabel: string;
  /** Height in px, the same as the chart it stands in for. */
  height?: number;
  className?: string;
}> = ({ ariaLabel, height, className }) => (
  <div
    role="img"
    aria-label={`${ariaLabel}: no data`}
    className={cn(
      "flex w-full items-center justify-center rounded-lg bg-[hsl(var(--surface-inset))] text-muted-foreground",
      height !== undefined && height < 32 ? "text-xs leading-none" : "text-sm",
      className,
    )}
    style={{ height }}
  >
    No data
  </div>
);
