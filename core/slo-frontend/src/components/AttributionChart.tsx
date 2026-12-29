import React from "react";
import { cn, usePerformance } from "@checkstack/ui";
import { buildAttributionView, type AttributionEntry } from "./attribution.logic";

interface AttributionChartProps {
  attribution: readonly AttributionEntry[];
  /** How much downtime the SLO allows over its window. */
  allowedMinutes: number;
  /** False when the SLO ignores downtime caused by a dependency. */
  countsDependencies: boolean;
  /** Dependencies whose downtime never counts, by system id. */
  neverCounted?: readonly string[];
  /** Names of the systems the person may see, by id. */
  systemNames: ReadonlyMap<string, string>;
}

const Part: React.FC<{ percent: number; className: string }> = ({ percent, className }) => {
  const { isLowPower } = usePerformance();
  if (percent <= 0) return <></>;
  return (
    <div
      className={cn(className, !isLowPower && "transition-all duration-500")}
      style={{ width: `${percent}%` }}
    />
  );
};

const LegendItem: React.FC<{ swatch: string; children: React.ReactNode }> = ({
  swatch,
  children,
}) => (
  <li className="flex items-center gap-1.5">
    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-sm", swatch)} />
    {children}
  </li>
);

/**
 * What used up the allowed downtime: the system itself or its dependencies, as
 * one stacked bar. When more was used than allowed, a mark shows where the
 * allowed downtime ended.
 */
export const AttributionChart: React.FC<AttributionChartProps> = (props) => {
  const view = buildAttributionView(props);
  const texts = [view.ownText, view.dependencyText, view.balanceText].filter(
    (text) => text !== null,
  );

  return (
    <div className="space-y-2">
      <div className={cn("relative", view.usedUpAtPercent !== null && "pt-5")}>
        <div
          role="img"
          aria-label={texts.join(". ")}
          className="flex h-6 overflow-hidden rounded-sm border border-border bg-inset"
        >
          <Part percent={view.ownPercent} className="bg-status-down" />
          <Part percent={view.dependencyPercent} className="bg-status-degraded" />
        </div>
        {view.usedUpAtPercent !== null && (
          <div
            data-testid="attribution-used-up"
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-foreground"
            style={{ left: `${view.usedUpAtPercent}%` }}
          >
            {/* The word goes to the side of the mark that has room for it. */}
            <span
              className={cn(
                "absolute top-0 whitespace-nowrap text-xs leading-none text-foreground",
                view.usedUpAtPercent > 50 ? "right-1.5" : "left-1.5",
              )}
            >
              All used up
            </span>
          </div>
        )}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <LegendItem swatch="bg-status-down">{view.ownText}</LegendItem>
        {view.dependencyText && (
          <LegendItem swatch="bg-status-degraded">{view.dependencyText}</LegendItem>
        )}
        {view.usedUpAtPercent === null ? (
          <LegendItem swatch="border border-border bg-inset">{view.balanceText}</LegendItem>
        ) : (
          // The part above the allowance is not a color of its own in the bar.
          <li>{view.balanceText}</li>
        )}
      </ul>

      {view.dependencies.length > 0 && (
        <ul className="space-y-0.5 pt-1 text-xs text-muted-foreground">
          {view.dependencies.map((dependency) => (
            <li key={dependency.key} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{dependency.name}</span>
              <span className="shrink-0 tabular-nums">{dependency.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
