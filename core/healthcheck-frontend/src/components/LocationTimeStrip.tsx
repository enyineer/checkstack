import React from "react";
import type { ResultVerdict } from "@checkstack/common";
import { countLabel } from "@checkstack/common";
import { cn, Panel, statusKindStyles, useDateFormatters } from "@checkstack/ui";
import type { StripRow } from "./run-viewer.logic";

const VERDICT_FILL: Record<ResultVerdict, string> = {
  passed: statusKindStyles.up.fill,
  degraded: statusKindStyles.degraded.fill,
  failed: statusKindStyles.down.fill,
  transportFailure: statusKindStyles.down.fill,
  error: statusKindStyles.down.fill,
};

const VERDICT_LABEL: Record<ResultVerdict, string> = {
  passed: "passed",
  degraded: "degraded",
  failed: "failed",
  transportFailure: "transport failure",
  error: "rule error",
};

export interface LocationTimeStripProps {
  rows: ReadonlyArray<StripRow>;
  failingLocations: number;
  selectedRunId?: string;
  onSelectRun: (props: { runId: string }) => void;
}

/**
 * Location x time strip of the loaded runs: one row per location (failing
 * now first), one cell per run, oldest to newest. A transport failure is a
 * hollow cell so it reads apart from a failed rule without color alone.
 * Cells are buttons that select the run.
 */
export const LocationTimeStrip: React.FC<LocationTimeStripProps> = ({
  rows,
  failingLocations,
  selectedRunId,
  onSelectRun,
}) => {
  const formatters = useDateFormatters();
  if (rows.length < 2) return null;
  return (
    <Panel as="section" aria-label="Runs by location">
      <p className="mb-2 text-xs text-muted-foreground">
        {failingLocations === 0
          ? `All ${countLabel({ count: rows.length, singular: "location" })} passing now`
          : `${failingLocations} of ${countLabel({ count: rows.length, singular: "location" })} failing now`}
      </p>
      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.locationKey} className="flex items-center gap-2">
            <span className="w-28 shrink-0 truncate text-xs" title={row.label}>
              {row.label}
            </span>
            <div className="flex min-w-0 flex-1 gap-px overflow-hidden">
              {row.cells.map((cell) => (
                // ui-kit-allow: raw-button 8x16px heat-strip data cell, a chart mark that selects a run rather than a button affordance
                <button
                  key={cell.runId}
                  type="button"
                  onClick={() => onSelectRun({ runId: cell.runId })}
                  aria-label={`${row.label}, ${formatters.dateTimeSeconds(cell.timestamp)}: ${VERDICT_LABEL[cell.verdict]}`}
                  aria-pressed={cell.runId === selectedRunId}
                  className={cn(
                    "h-4 w-2 shrink-0 rounded-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    cell.verdict === "transportFailure"
                      ? cn("border bg-card", statusKindStyles.down.border)
                      : VERDICT_FILL[cell.verdict],
                    cell.runId === selectedRunId && "ring-2 ring-foreground",
                  )}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
};
