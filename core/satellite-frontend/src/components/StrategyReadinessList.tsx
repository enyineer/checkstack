import React from "react";
import { cn } from "@checkstack/ui";
import type { Satellite } from "@checkstack/satellite-common";
import { unreadyStrategies } from "../lib/strategy-readiness";

export interface StrategyReadinessListProps {
  satellite: Pick<Satellite, "name" | "strategyReadiness">;
  className?: string;
}

/**
 * The check types this satellite reported it cannot run, each with the reason
 * (for example a Browser check on a satellite without a browser). Renders
 * nothing when it can run everything it reported on, or never reported: checks
 * of those types can still be assigned.
 */
export const StrategyReadinessList: React.FC<StrategyReadinessListProps> = ({
  satellite,
  className,
}) => {
  const unready = unreadyStrategies({ satellite });
  if (unready.length === 0) return;
  return (
    <ul className={cn("space-y-2", className)}>
      {unready.map((strategy) => (
        <li key={strategy.id} className="flex flex-col gap-0.5">
          <span className="text-sm font-medium text-foreground">
            No {strategy.label} checks
          </span>
          <span className="text-xs text-muted-foreground">{strategy.reason}</span>
        </li>
      ))}
    </ul>
  );
};
