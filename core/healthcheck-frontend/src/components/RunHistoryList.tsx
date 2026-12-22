import React from "react";
import { Skeleton, VirtualList, cn, useDateFormatters } from "@checkstack/ui";
import { Archive, GitCompare } from "lucide-react";
import { RESULT_VERDICT_WORD, type ResultVerdict } from "@checkstack/common";
import type { AggregatedBucket } from "@checkstack/healthcheck-common";
import type { RunHistoryRow } from "./runHistoryRows.logic";
import {
  RunEnvironmentChip,
  RunSourceChip,
  RunTimestamp,
  type EnvironmentLabel,
  type HealthCheckRunDetailed,
} from "./HealthCheckRunsTable";
import { HealthStatusPill } from "./HealthStatusPill";
import {
  kindStyles,
  type HealthDisplayKind,
} from "./healthcheckDisplay.logic";
import { decidingRuleText, runVerdict } from "./run-viewer.logic";

const VERDICT_DISPLAY: Record<ResultVerdict, { kind: HealthDisplayKind; label: string }> = {
  passed: { kind: "up", label: RESULT_VERDICT_WORD.passed },
  degraded: { kind: "degraded", label: RESULT_VERDICT_WORD.degraded },
  failed: { kind: "down", label: RESULT_VERDICT_WORD.failed },
  transportFailure: { kind: "down", label: RESULT_VERDICT_WORD.transportFailure },
  error: { kind: "down", label: RESULT_VERDICT_WORD.error },
};

export interface RunHistoryListProps {
  rows: RunHistoryRow<HealthCheckRunDetailed>[];
  selectedRunId?: string;
  onSelectRun: (props: { runId: string }) => void;
  /** ArrowUp/ArrowDown or k/j from within the list (prev = newer, next = older). */
  onKeyNavigate: (props: { direction: "prev" | "next" }) => void;
  /** The run marked for compare (`x`). */
  markedRunId?: string;
  /** `x` on a run: mark it for compare, or unmark it. */
  onToggleMark?: (props: { runId: string }) => void;
  /** `d`: toggle the diff in the detail pane. */
  onToggleDiff?: () => void;
  loading: boolean;
  /** Dim rows while a refetch is in flight (stale-while-revalidate). */
  isStale: boolean;
  /**
   * EVERY environment in the instance. Required for the same reason as on
   * `HealthCheckRunsTable`: an id missing from this list is rendered as
   * "Removed environment", which is only true if the full list was supplied.
   */
  environmentLabels: EnvironmentLabel[];
  emptyMessage: string;
  /** Height classes for the scroll container. */
  className?: string;
}

/** Status kind for an aggregate bucket: honest about any failures in the window. */
function bucketKind(bucket: AggregatedBucket): HealthDisplayKind {
  if (bucket.degradedCount === 0 && bucket.unhealthyCount === 0) return "up";
  return bucket.successRate >= 90 ? "degraded" : "down";
}

function estimateRowSize({
  item,
}: {
  item: RunHistoryRow<HealthCheckRunDetailed>;
}): number {
  switch (item.kind) {
    case "run": {
      return 76;
    }
    case "retentionDivider": {
      return 40;
    }
    default: {
      return 56;
    }
  }
}

function rowKey({
  item,
}: {
  item: RunHistoryRow<HealthCheckRunDetailed>;
}): string {
  switch (item.kind) {
    case "run": {
      return `run-${item.run.id}`;
    }
    case "retentionDivider": {
      return "retention-divider";
    }
    default: {
      return `agg-${new Date(item.bucket.bucketStart).getTime()}`;
    }
  }
}

/**
 * The master list of the run-history split view: a virtualized listbox of
 * dense run rows (verdict, time, location, and the deciding rule of a
 * non-passing run), ending (on the last page) with the retention divider and
 * the aggregate buckets that survive it. Keyboard: Enter/Space select,
 * ArrowUp/ArrowDown or k/j walk runs, x marks a run for compare, d toggles
 * the diff. Aggregate rows are informational only: there is no per-run
 * detail behind them.
 */
export const RunHistoryList: React.FC<RunHistoryListProps> = ({
  rows,
  selectedRunId,
  onSelectRun,
  onKeyNavigate,
  markedRunId,
  onToggleMark,
  onToggleDiff,
  loading,
  isStale,
  environmentLabels,
  emptyMessage,
  className,
}) => {
  const formatters = useDateFormatters();
  const envNameById = new Map(
    environmentLabels.map((e) => [e.id, e.name]),
  );

  const firstRunId = rows.find((r) => r.kind === "run")?.run.id;
  const selectedIndex = rows.findIndex(
    (r) => r.kind === "run" && r.run.id === selectedRunId,
  );

  if (loading && rows.length === 0) {
    return (
      <div className={cn("space-y-2", className)} aria-busy="true">
        <Skeleton variant="row" />
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div
        className={cn(
          "flex items-center justify-center rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground",
          className,
        )}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      className={cn(isStale && "opacity-50", className)}
      role="listbox"
      aria-label="Runs"
      aria-activedescendant={selectedRunId ? `run-option-${selectedRunId}` : undefined}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key === "ArrowUp" || event.key === "k") {
          event.preventDefault();
          onKeyNavigate({ direction: "prev" });
        } else if (event.key === "ArrowDown" || event.key === "j") {
          event.preventDefault();
          onKeyNavigate({ direction: "next" });
        } else if (event.key === "x" && selectedRunId && onToggleMark) {
          event.preventDefault();
          onToggleMark({ runId: selectedRunId });
        } else if (event.key === "d" && onToggleDiff) {
          event.preventDefault();
          onToggleDiff();
        }
      }}
    >
      <VirtualList
        items={rows}
        getKey={rowKey}
        estimateSize={estimateRowSize}
        scrollToIndex={selectedIndex === -1 ? undefined : selectedIndex}
        className="h-full rounded-md border"
        renderItem={({ item }) => {
          switch (item.kind) {
            case "run": {
              const run = item.run;
              const verdict = VERDICT_DISPLAY[runVerdict(run)];
              const deciding = decidingRuleText(run);
              const selected = run.id === selectedRunId;
              const marked = run.id === markedRunId;
              // Roving tabindex: the selected run (or the first when none is
              // selected) is the list's single tab stop.
              const isTabStop = selected || (!selectedRunId && run.id === firstRunId);
              return (
                <div
                  id={`run-option-${run.id}`}
                  role="option"
                  aria-selected={selected}
                  tabIndex={isTabStop ? 0 : -1}
                  onClick={() => onSelectRun({ runId: run.id })}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onSelectRun({ runId: run.id });
                  }}
                  className={cn(
                    "relative cursor-pointer border-b border-border/60 px-3 py-2 transition-colors hover:bg-surface-inset",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    selected && "bg-surface-inset",
                  )}
                >
                  {selected && (
                    <span
                      className={cn(
                        "absolute inset-y-0 left-0 w-1",
                        kindStyles[verdict.kind].accent,
                      )}
                      aria-hidden
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 pl-1">
                    <span className="flex items-center gap-1.5">
                      <HealthStatusPill status={verdict.kind} label={verdict.label} />
                      {marked && (
                        <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
                          <GitCompare className="h-3 w-3" aria-hidden />
                          Marked
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      <RunTimestamp timestamp={run.timestamp} />
                    </span>
                  </div>
                  {deciding && (
                    <p className="mt-1 truncate pl-1 text-xs text-muted-foreground" title={deciding}>
                      {deciding}
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-1">
                    <RunEnvironmentChip
                      environmentId={run.environmentId}
                      label={
                        run.environmentId
                          ? envNameById.get(run.environmentId)
                          : undefined
                      }
                    />
                    <RunSourceChip
                      sourceId={run.sourceId}
                      sourceLabel={run.sourceLabel}
                    />
                  </div>
                </div>
              );
            }
            case "retentionDivider": {
              return (
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-xs text-muted-foreground">
                    Aggregated before {formatters.date(item.cutoff)}
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              );
            }
            default: {
              const bucket = item.bucket;
              const kind = bucketKind(bucket);
              return (
                <div className="flex items-center gap-3 border-b border-border/40 px-3 py-2">
                  <Archive
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-muted-foreground">
                      {formatters.dateTime(bucket.bucketStart)} –{" "}
                      {formatters.time(bucket.bucketEnd)}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-xs font-medium tabular-nums",
                      kindStyles[kind].pill,
                      "rounded-sm px-2 py-0.5",
                    )}
                  >
                    {Math.round(bucket.successRate)}% healthy · {bucket.runCount}{" "}
                    runs
                  </span>
                </div>
              );
            }
          }
        }}
      />
    </div>
  );
};
