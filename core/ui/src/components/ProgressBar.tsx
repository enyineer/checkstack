import * as React from "react";
import { cn } from "../utils";
import type { Tone } from "./tone";
import { usePerformance } from "./PerformanceProvider";

const FILL_CLASS: Record<Tone, string> = {
  neutral: "bg-primary",
  muted: "bg-status-nodata",
  success: "bg-status-ok",
  warning: "bg-status-warn",
  danger: "bg-status-down",
  info: "bg-status-info",
};

const TRACK_HEIGHT: Record<"sm" | "md", string> = { sm: "h-1.5", md: "h-2" };

/** `value / max` as a whole-number-safe percentage clamped to 0..100. Pure. */
export function progressPercent({
  value,
  max,
}: {
  value: number;
  max: number;
}): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
}

export interface ProgressBarProps {
  value: number;
  /** The value that fills the bar. Default 100. */
  max?: number;
  /** Fill colour; `success`/`warning`/`danger` for a threshold, never for decoration. */
  tone?: Tone;
  size?: "sm" | "md";
  /** Accessible name ("Storage used"). Required: a bar has no text of its own. */
  ariaLabel: string;
  /** Spoken value when the percentage is not enough ("3.2 GB of 10 GB"). */
  valueText?: string;
  className?: string;
}

/**
 * A single horizontal meter (a stacked, multi-part bar is `DistributionBar`) (`role="progressbar"`): storage used, an error
 * budget, a share. One track height, one radius, token fills, and no width
 * animation on a low-power device. Tone by threshold only; the value should
 * also be visible as text near the bar (colour is never the only signal).
 */
export function ProgressBar({
  value,
  max = 100,
  tone = "neutral",
  size = "md",
  ariaLabel,
  valueText,
  className,
}: ProgressBarProps): React.ReactElement {
  const { isLowPower } = usePerformance();
  const percent = progressPercent({ value, max });
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, Math.max(0, value))}
      aria-valuetext={valueText}
      className={cn("w-full overflow-hidden rounded bg-inset", TRACK_HEIGHT[size], className)}
    >
      <div
        className={cn(
          "h-full rounded",
          FILL_CLASS[tone],
          !isLowPower && "transition-[width]",
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
