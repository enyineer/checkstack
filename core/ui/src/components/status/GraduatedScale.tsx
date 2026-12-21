import * as React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { cn } from "../../utils";
import { statusKindStyles } from "./status-styles";

/** Clamp a percentage to 0..100; `null`/NaN become `null` (no bar). */
export function clampPercent(value: number | null | undefined): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return Math.min(100, Math.max(0, value));
}

export interface GraduatedScaleProps {
  /** Filled share, 0..100 (clamped). `null` draws the ruler with no bar. */
  percent: number | null;
  /** Colours the bar. Never the accent: a scale shows a status, not a brand. */
  status: StatusOrNeutral;
  /** Tick positions in percent. Defaults to 25 / 50 / 75. */
  ticks?: readonly number[];
  /** Optional marker (e.g. a target), drawn as a full-height ink tick. */
  marker?: number;
  ariaLabel: string;
  className?: string;
}

/**
 * A graduated ruler: a 14px track with a bottom rule, 10px tick marks and a
 * 6px bar in the status colour. The flat replacement for the radial gauge:
 * a linear scale is easier to compare and reads at any width.
 */
export const GraduatedScale: React.FC<GraduatedScaleProps> = ({
  percent,
  status,
  ticks = [25, 50, 75],
  marker,
  ariaLabel,
  className,
}) => {
  const value = clampPercent(percent);
  return (
    <div
      // A meter needs aria-valuenow; with no data there is no value, so the
      // empty scale is a labelled image instead.
      {...(value === null || value === undefined
        ? { role: "img" }
        : {
            role: "meter",
            "aria-valuemin": 0,
            "aria-valuemax": 100,
            "aria-valuenow": value,
          })}
      aria-label={ariaLabel}
      className={cn(
        "relative h-[14px] w-full border-b border-border-strong",
        className,
      )}
    >
      {ticks.map((t) => (
        <span
          key={t}
          aria-hidden
          className="absolute bottom-0 h-[10px] w-px bg-border-strong"
          style={{ left: `${t}%` }}
        />
      ))}
      {value !== null && (
        <span
          aria-hidden
          data-testid="graduated-scale-bar"
          className={cn(
            "absolute bottom-0 left-0 h-[6px]",
            // 0 still draws a stub: an empty bar is not "no bar".
            value === 0 && "min-w-[3px]",
            statusKindStyles[status].fill,
          )}
          style={{ width: `${value}%` }}
        />
      )}
      {marker !== undefined && (
        <span
          aria-hidden
          className="absolute bottom-0 h-[14px] w-[2px] bg-foreground"
          style={{ left: `calc(${clampPercent(marker) ?? 0}% - 1px)` }}
        />
      )}
    </div>
  );
};
