import React from "react";
import { cn, focusRing, touchTarget } from "../../utils";
import { Spinner } from "../Spinner";
import { StatusBadge } from "../status/StatusBadge";
import { describeStepBadge, type StepRunStatus } from "./step-badge.logic";

export interface StepBadgeProps {
  status: StepRunStatus;
  /** How long the step took in the last run. */
  durationMs?: number;
  /** How many variables the step extracted in the last run. */
  variableCount?: number;
  /**
   * Makes the badge a button (typically opens the step test drawer at this
   * step). Without it the badge is plain text.
   */
  onClick?: () => void;
  className?: string;
}

/**
 * A step's last run at a glance: status (glyph and word, never colour alone),
 * duration and the number of extracted variables. Put it in a step card's
 * header (`ActionCard`'s `trailing`).
 */
export const StepBadge: React.FC<StepBadgeProps> = ({
  status,
  durationMs,
  variableCount,
  onClick,
  className,
}) => {
  const description = describeStepBadge({ status, durationMs, variableCount });
  const [word, ...rest] = description.parts;
  const content = (
    <>
      {status === "running" ? (
        // Work in progress is no health status, so it has no status glyph:
        // the spinner is its mark (it stands still on a low-power device).
        <span className="inline-flex items-center gap-1.5 text-xs font-medium leading-none text-muted-foreground">
          <Spinner className="size-3" />
          <span>{word}</span>
        </span>
      ) : (
        <StatusBadge status={description.status} label={word} size="sm" />
      )}
      {rest.length > 0 && (
        <span className="text-xs text-muted-foreground tabular-nums">
          {rest.join(" · ")}
        </span>
      )}
    </>
  );
  const base = "inline-flex shrink-0 items-center gap-2 rounded px-1";
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        data-step-badge={status}
        className={cn(base, "hover:bg-hover", focusRing, touchTarget, className)}
      >
        {content}
        <span className="sr-only">. Open test result</span>
      </button>
    );
  }
  return (
    <span
      role="group"
      aria-label={description.accessibleLabel}
      data-step-badge={status}
      className={cn(base, className)}
    >
      {content}
    </span>
  );
};
