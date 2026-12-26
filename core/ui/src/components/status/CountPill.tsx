import * as React from "react";
import { cn } from "../../utils";

export interface CountPillProps {
  /** Count of things needing attention (down/degraded/...). */
  problems?: number;
  /** Total count. */
  total?: number;
  /**
   * Force a look. By default the pill is a `problem` (red outline, "1 failing")
   * when `problems > 0`, otherwise a muted `total`.
   */
  variant?: "problem" | "total";
  /**
   * The word after the problems, for this count: "54 errors". The total is left
   * to the explanation. With a `total` it defaults to "failing", because two
   * numbers ("1/4") do not say what they count.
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

/** The word for problems out of a total, when the caller names none. */
const DEFAULT_PROBLEM_WORD = "failing";

/** The word that follows the problem count, if any. */
function problemWordOf({
  total,
  problemWord,
}: Pick<CountPillProps, "total" | "problemWord">): string | undefined {
  return problemWord ?? (total === undefined ? undefined : DEFAULT_PROBLEM_WORD);
}

/** The text a count pill shows: "1 failing", "1", "4", or "" when there is nothing to count. */
export function countPillText({
  problems,
  total,
  variant,
  problemWord,
}: Pick<CountPillProps, "problems" | "total" | "variant" | "problemWord">): string {
  const isProblem = variant === "problem" || (variant === undefined && (problems ?? 0) > 0);
  if (isProblem) {
    const word = problemWordOf({ total, problemWord });
    const count = formatCount(problems ?? 0);
    return word === undefined ? count : `${count} ${word}`;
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
 * read as a red outlined "1 failing"; plain totals stay muted. Square corners,
 * no fill.
 */
export const CountPill: React.FC<CountPillProps> = ({
  problems,
  total,
  variant,
  ariaLabel,
  problemWord,
  problemNoun = problemWordOf({ total, problemWord }),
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
        "inline-flex h-[18px] min-w-[18px] items-center justify-center whitespace-nowrap border bg-card px-1 text-xs font-medium leading-none tabular-nums",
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
