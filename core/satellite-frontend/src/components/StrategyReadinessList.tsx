import React from "react";
import { cn } from "@checkstack/ui";
import type { SatelliteStrategyReadinessMap } from "@checkstack/satellite-common";
import { unreadyStrategies } from "../lib/strategy-readiness";

export interface StrategyReadinessListProps {
  strategyReadiness: SatelliteStrategyReadinessMap;
  className?: string;
}

/**
 * The check types this satellite reported it cannot run, each with the reason
 * (for example a Browser check on a host without Chromium). Renders nothing
 * when the satellite can run everything it reported on, or never reported:
 * checks of those types can still be assigned.
 */
export const StrategyReadinessList: React.FC<StrategyReadinessListProps> = ({
  strategyReadiness,
  className,
}) => {
  const unready = unreadyStrategies({ strategyReadiness });
  if (unready.length === 0) return;
  return (
    <ul className={cn("space-y-2", className)}>
      {unready.map((strategy) => (
        <li key={strategy.id} className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-foreground">
            {strategy.label} checks cannot run here
          </span>
          <span className="text-xs text-muted-foreground">{strategy.reason}</span>
        </li>
      ))}
    </ul>
  );
};
