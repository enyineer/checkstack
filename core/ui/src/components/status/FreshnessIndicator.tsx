import * as React from "react";
import { useState } from "react";
import { cn, focusRing, touchTarget } from "../../utils";
import { useNow } from "../../hooks/useNow";
import { StatusGlyph } from "./StatusGlyph";
import {
  freshnessText,
  freshnessTickMs,
  type FreshnessMode,
} from "./FreshnessIndicator.logic";

export interface FreshnessIndicatorProps {
  mode: FreshnessMode;
  updatedAt?: Date;
  pausedAt?: Date;
  /** Makes the indicator a toggle button (pause / resume live updates). */
  onToggle?: () => void;
  className?: string;
}

const markClass: Record<FreshnessMode, string> = {
  live: "bg-status-up",
  stale: "bg-status-degraded",
  paused: "",
};

/**
 * "Live · updated 8s ago" / "Paused at 14:22". A static 6px square marks the
 * mode (no pulse, so there is nothing to gate on low-power devices); the text
 * re-renders on a shared ticker (`useNow`).
 */
export const FreshnessIndicator: React.FC<FreshnessIndicatorProps> = ({
  mode,
  updatedAt,
  pausedAt,
  onToggle,
  className,
}) => {
  // The tick cadence only needs to be right within one tick, so derive it
  // from the time this instance first rendered rather than re-subscribing
  // every second.
  const [mountedAt] = useState(() => new Date());
  const now = useNow({ intervalMs: freshnessTickMs({ updatedAt, now: mountedAt }) });
  const text = freshnessText({ mode, updatedAt, pausedAt, now });
  const mark =
    mode === "paused" ? (
      <StatusGlyph status="paused" size={8} />
    ) : (
      <span aria-hidden className={cn("inline-block size-1.5", markClass[mode])} />
    );
  const classes = cn(
    "inline-flex items-center gap-1.5 text-xs text-muted-foreground numeric",
    className,
  );
  if (!onToggle) {
    return (
      <span className={classes} data-mode={mode}>
        {mark}
        <span>{text}</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      data-mode={mode}
      aria-pressed={mode === "paused"}
      title={mode === "paused" ? "Resume live updates" : "Pause live updates"}
      className={cn(
        classes,
        focusRing,
        touchTarget,
        // The hover fill needs room, the text must not move: without the
        // negative margin it stood 4px off the column above and below it.
        "-mx-1 rounded px-1 py-0.5 hover:bg-hover",
      )}
    >
      {mark}
      <span>{text}</span>
    </button>
  );
};
