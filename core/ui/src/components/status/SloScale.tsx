import * as React from "react";
import type { StatusKind } from "@checkstack/common";
import { cn } from "../../utils";
import { GraduatedScale } from "./GraduatedScale";

export interface SloScaleProps {
  /** Error budget remaining, in percent. `null` = no data yet (no bar). */
  remainingPercent: number | null;
  /** SLO status (see `sloTierToKind` in `@checkstack/slo-common`). */
  status: StatusKind;
  /** Tick positions in percent. Defaults to 25 / 50 / 75. */
  ticks?: readonly number[];
  ariaLabel?: string;
  className?: string;
}

/**
 * The SLO error-budget ruler: how much budget is left, on a graduated scale,
 * with the bar in the SLO's status colour (never the accent).
 */
export const SloScale: React.FC<SloScaleProps> = ({
  remainingPercent,
  status,
  ticks,
  ariaLabel,
  className,
}) => (
  <GraduatedScale
    percent={remainingPercent}
    status={status}
    ticks={ticks}
    ariaLabel={
      ariaLabel ??
      (remainingPercent === null
        ? "Error budget: no data"
        : `Error budget remaining: ${Math.round(Math.max(0, remainingPercent))}%`)
    }
    // A used-up budget must not read as a pale, empty track that looks fine:
    // outline the track in the down color (the bar stub is drawn by the scale).
    className={cn(
      remainingPercent !== null && remainingPercent <= 0 && "ring-1 ring-status-down",
      className,
    )}
  />
);
