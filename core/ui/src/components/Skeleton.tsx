import React from "react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";

/**
 * Built-in skeleton shapes. Each maps to a sensible default footprint so a
 * loading placeholder matches the real content's size (no layout shift on
 * resolve). Pass `className` to fine-tune any variant.
 *
 * - `text`  : a single line of text.
 * - `card`  : an empty card: its border and background are the real ones, only the
 *             lines in it pulse.
 * - `row`   : a table/list row, height driven by the `--d-row` density token.
 * - `chart` : a chart-sized block, height driven by the `--d-spark-h`-aware
 *             chart area (defaults to a 12rem plot).
 */
export type SkeletonVariant = "text" | "card" | "row" | "chart";

const VARIANT_CLASS: Record<SkeletonVariant, string> = {
  text: "h-4 w-full rounded",
  card: "h-32 w-full rounded-lg border border-border bg-card",
  row: "h-[var(--d-row)] w-full rounded-md",
  chart: "h-48 w-full rounded-lg",
};

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * Built-in shape preset. Omit to get the bare block and size it
   * yourself via `className` (the original behaviour).
   */
  variant?: SkeletonVariant;
  /**
   * Override / extend the sizing & shape. Applied after the variant classes,
   * so it always wins.
   */
  className?: string;
}

/**
 * Skeleton - a pulsing placeholder block for loading states.
 *
 * Filled with the `--skeleton` token, at least 1.3:1 on every surface. For
 * something that is a card, use the `card` variant or put the blocks in a
 * bordered `bg-card` box.
 *
 * Honours {@link usePerformance}: when `isLowPower` is true the pulse
 * animation is dropped, leaving a static block so low-power
 * devices aren't forced through an infinite animation loop.
 */
export const Skeleton = React.forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, variant, ...props }, ref) => {
    const { isLowPower } = usePerformance();

    if (variant === "card") {
      const line = cn("block rounded bg-skeleton", !isLowPower && "animate-pulse");
      return (
        <div
          ref={ref}
          aria-hidden="true"
          className={cn("overflow-hidden p-4", VARIANT_CLASS.card, className)}
          {...props}
        >
          <span className={cn(line, "mb-3 h-5 w-2/5")} />
          <span className={cn(line, "mb-2 h-3 w-full")} />
          <span className={cn(line, "h-3 w-4/5")} />
        </div>
      );
    }

    return (
      <div
        ref={ref}
        aria-hidden="true"
        className={cn(
          "rounded bg-skeleton",
          variant && VARIANT_CLASS[variant],
          !isLowPower && "animate-pulse",
          className,
        )}
        {...props}
      />
    );
  },
);

Skeleton.displayName = "Skeleton";
