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
  /**
   * The word after the problems, for this count: "54 errors". The pill then says
   * only that, and leaves the total to the explanation.
   */
  problemWord?: string;
  /** Overrides the explanation (also the hover title) wholesale. */
  ariaLabel?: string;
  /** What `problems` counts, plural ("errors"): explains the fraction. */
  problemNoun?: string;
  /** What `total` counts, plural ("lines"): explains the fraction. */
  totalNoun?: string;
  className?: string;
}

/** The text a count pill shows: "1/4", "1", "4", or "" when there is nothing to count. */
export function countPillText({
  problems,
  total,
  variant,
  problemWord,
}: Pick<CountPillProps, "problems" | "total" | "variant" | "problemWord">): string {
  const isProblem = variant === "problem" || (variant === undefined && (problems ?? 0) > 0);
  if (isProblem) {
    if (problemWord !== undefined) return `${formatCount(problems ?? 0)} ${problemWord}`;
    // "8/8" reads as a score: when everything counted is a problem, say "8".
    if (total === undefined || total === problems) return formatCount(problems ?? 0);
    return `${formatCount(problems ?? 0)}/${formatCount(total)}`;
  }
  if (total !== undefined) return formatCount(total);
  return problems === undefined ? "" : formatCount(problems);
}

const formatCount = (n: number) => n.toLocaleString("en-US");

/** The sentence a problem pill explains itself with ("54 errors of 1,030 lines"). */
function problemLabel({
  problems,
  total,
  problemNoun,
  totalNoun,
}: {
  problems: number;
  total: number | undefined;
  problemNoun: string | undefined;
  totalNoun: string | undefined;
}): string {
  const noun = problemNoun ?? "with problems";
  if (total === undefined || total === problems) return `${formatCount(problems)} ${noun}`;
  if (problemNoun === undefined) {
    return `${formatCount(problems)} of ${formatCount(total)} ${totalNoun ?? "with problems"}`;
  }
  return `${formatCount(problems)} ${noun} of ${formatCount(total)}${totalNoun ? ` ${totalNoun}` : ""}`;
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
  problemWord,
  problemNoun = problemWord,
  totalNoun,
  className,
}) => {
  const text = countPillText({ problems, total, variant, problemWord });
  if (text === "") return <></>;
  const problem = countPillIsProblem({ problems, variant });
  const label =
    ariaLabel ??
    (problem
      ? problemLabel({ problems: problems ?? 0, total, problemNoun, totalNoun })
      : `${text} ${totalNoun ?? "total"}`);
  return (
    <span
      aria-label={label}
      title={label}
      data-variant={problem ? "problem" : "total"}
      className={cn(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center border bg-card px-1 text-xs font-medium leading-none tabular-nums",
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
