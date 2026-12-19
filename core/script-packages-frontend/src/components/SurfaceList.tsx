import React from "react";
import { cn, usePerformance } from "@checkstack/ui";

/**
 * A flat list surface (Porcelain): one opaque bordered container with
 * hairline dividers, so a set of rows reads as one surface rather than bare
 * divider lines. Rows are supplied as children and should use
 * `SurfaceListRow` for consistent hover + density.
 */
export const SurfaceList: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => (
  <ul
    className={cn(
      "divide-y divide-border overflow-hidden rounded-md border border-border bg-card",
      className,
    )}
  >
    {children}
  </ul>
);

/**
 * A single row inside a `SurfaceList`: density-token padding, a hover on the
 * inset surface, and a comfortable leading/trailing rhythm.
 */
export const SurfaceListRow: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => {
  const { isLowPower } = usePerformance();
  return (
    <li
      className={cn(
        "flex items-center justify-between gap-3 px-[var(--d-pad)] py-2.5 hover:bg-surface-inset",
        !isLowPower && "transition-colors",
        className,
      )}
    >
      {children}
    </li>
  );
};
