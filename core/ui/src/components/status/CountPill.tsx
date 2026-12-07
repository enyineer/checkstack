import * as React from "react";
import { cn } from "../../utils";

export interface CountPillProps {
  /** Count of things needing attention (down/degraded/...). */
  problems?: number;
  /** Total count. */
  total?: number;
  /**
   * Force a look. By default the pill is a `problem` (red outline, "1/4")
   * when `problems > 0`, otherwise a muted `total`.
   */
  variant?: "problem" | "total";
  ariaLabel?: string;
  className?: string;
}

/** The text a count pill shows: "1/4", "1", "4", or "" when there is nothing to count. */
export function countPillText({
  problems,
  total,
  variant,
}: Pick<CountPillProps, "problems" | "total" | "variant">): string {
  const isProblem = variant === "problem" || (variant === undefined && (problems ?? 0) > 0);
  if (isProblem) {
    return total === undefined ? String(problems ?? 0) : `${problems ?? 0}/${total}`;
  }
  if (total !== undefined) return String(total);
  return problems === undefined ? "" : String(problems);
}

/** Whether the pill renders in the problem look. */
export function countPillIsProblem({
  problems,
  variant,
}: Pick<CountPillProps, "problems" | "variant">): boolean {
  return variant === "problem" || (variant === undefined && (problems ?? 0) > 0);
}

/**
 * A small mono count box for tabs, nav items and group headers. Problems
 * read as a red outlined "1/4"; plain totals stay muted. Square corners,
 * no fill.
 */
export const CountPill: React.FC<CountPillProps> = ({
  problems,
  total,
  variant,
  ariaLabel,
  className,
}) => {
  const text = countPillText({ problems, total, variant });
  if (text === "") return <></>;
  const problem = countPillIsProblem({ problems, variant });
  const label =
    ariaLabel ??
    (problem
      ? total === undefined
        ? `${problems ?? 0} with problems`
        : `${problems ?? 0} of ${total} with problems`
      : `${text} total`);
  return (
    <span
      aria-label={label}
      data-variant={problem ? "problem" : "total"}
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center border bg-card px-1 font-mono text-xs leading-none numeric",
        problem
          ? "border-status-down text-status-down-text"
          : "border-border text-muted-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
};
