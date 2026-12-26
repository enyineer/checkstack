import React from "react";
import {
  Pagination,
  DataTable,
  type ListColumns,
  type DataTableFacetControl,
  type DataTableFilterState,
  useKeptPrevious,
  cn,
  formatDateTime,
  linkClass,
  touchHitArea,
  timeColumn,
  useDateFormatters,
  NoValue,
} from "@checkstack/ui";
import { Satellite, Server, Layers } from "lucide-react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes, type RunExplanation } from "@checkstack/healthcheck-common";
import { runOutcome, runReason } from "./run-viewer.logic";
import { RunsEmptyState } from "./RunsEmptyState";
import { runSubjectLabels } from "./run-subjects.logic";

/**
 * Stacks the absolute datetime (primary line) over the relative "x ago" string
 * (muted, secondary) so the exact time is visible at a glance instead of hidden
 * behind a hover tooltip. The full-precision timestamp stays on `title` for the
 * seconds/timezone detail.
 */
export const RunTimestamp: React.FC<{
  timestamp: Date;
  align?: "start" | "end";
}> = ({ timestamp, align = "start" }) => {
  const formatters = useDateFormatters();
  return (
    <span
      className={cn(
        "flex flex-col leading-tight",
        align === "end" ? "items-end" : "items-start",
      )}
      title={formatters.dateTimeSeconds(timestamp)}
    >
      <span className="tabular-nums text-foreground">{formatters.dateTime(timestamp)}</span>
      <span className="text-xs text-muted-foreground">
        {formatters.relative(timestamp)}
      </span>
    </span>
  );
};

/** Neutral metadata chip on surface tokens; the table's signal hue is reserved
 * for the remote/satellite source so the data reads consistently. */
const NEUTRAL_CHIP =
  "inline-flex items-center gap-1 rounded-sm border border-border/60 bg-surface-inset px-1.5 py-0.5 text-xs text-muted-foreground";
const SIGNAL_CHIP =
  "inline-flex items-center gap-1 rounded-sm border border-border/60 bg-surface-inset px-1.5 py-0.5 text-xs text-status-degraded-text";

export const RunEnvironmentChip: React.FC<{
  environmentId?: string;
  label?: string;
  /**
   * Show that a run has no environment. Only where a heading already says
   * "Environment" (the table column); among a row's chips it says nothing in
   * particular, so there the chip is left out.
   */
  showEmpty?: boolean;
}> = ({ environmentId, label, showEmpty }) => {
  // `label` is resolved by the caller against the FULL environment list, so an
  // absent one means the environment was deleted - see
  // `resolveRunEnvironmentLabel` for why those two cases must stay distinct.
  if (!environmentId) {
    return showEmpty ? <NoValue className="text-xs" /> : null;
  }
  return (
    <span className={NEUTRAL_CHIP}>
      <Layers className="h-3 w-3" />
      {label ?? "Removed environment"}
    </span>
  );
};

export const RunSourceChip: React.FC<{
  sourceId?: string;
  sourceLabel?: string;
}> = ({ sourceId, sourceLabel }) =>
  sourceId ? (
    <span className={SIGNAL_CHIP}>
      <Satellite className="h-3 w-3" />
      {sourceLabel ?? "Remote"}
    </span>
  ) : (
    <span className={NEUTRAL_CHIP}>
      <Server className="h-3 w-3" />
      {sourceLabel ?? "Local"}
    </span>
  );

export interface HealthCheckRunDetailed {
  id: string;
  configurationId: string;
  /** The check's name (`getDetailedHistory` names it); absent when deleted. */
  configurationName?: string;
  systemId: string;
  status: "healthy" | "unhealthy" | "degraded";
  /**
   * Full run result. Optional: list endpoints (e.g. the drawer's public
   * history) omit it, and their rows show the status without a reason.
   */
  result?: Record<string, unknown>;
  /** Why the run ended as it did, from the server; travels with `result`. */
  explanation?: RunExplanation;
  timestamp: Date;
  /**
   * Environment this run executed for (per-environment fan-out). undefined =
   * env-less run (opt-out / no membership).
   */
  environmentId?: string;
  /** Source ID for result attribution (undefined = local core, UUID = satellite) */
  sourceId?: string;
  /** Human-readable source label (e.g. "Local" or "EU West (eu-west-1)") */
  sourceLabel?: string;
}

export interface EnvironmentLabel {
  id: string;
  name: string;
}

export interface HealthCheckRunsTableProps {
  runs: HealthCheckRunDetailed[];
  loading: boolean;
  /** A filter is set: an empty list then says so, with `onClearFilters`. */
  filtered?: boolean;
  /** The runs follow the time range of the top bar (an empty list says so). */
  ranged?: boolean;
  /**
   * id -> name map for the Environment column, covering EVERY environment in
   * the instance (see `useEnvironmentLabels`) - not just those currently
   * assigned to a system.
   *
   * REQUIRED, and deliberately so: an id that is absent from this list is
   * rendered as "Removed environment", a claim that is only sound when the full
   * list was actually supplied. While the prop was optional, a page that simply
   * forgot it labeled every live environment as removed - a failure that lies
   * rather than degrading visibly. Pass `[]` only if you genuinely mean "no
   * environments exist".
   */
  environmentLabels: EnvironmentLabel[];
  /**
   * Show what each run belongs to: the System column (named from
   * `systemNames`) and, unless `showCheck` is false, the Health check column.
   * Names only, never ids (final UX critique H2).
   */
  subjects?: {
    systemNames: ReadonlyMap<string, string>;
    /** False on a page about ONE check, where every row has the same check. */
    showCheck?: boolean;
  };
  /** Number of columns for the expanded result row */
  colSpan?: number;
  /**
   * Selection callback. When absent, rows are non-interactive (no pointer,
   * no keyboard affordance). Navigation is the CALLER's concern.
   */
  onRowSelect?: (run: HealthCheckRunDetailed) => void;
  /** The currently selected run, highlighted with an accent stripe. */
  selectedRunId?: string;
  /** Pagination state from usePagination hook */
  pagination?: {
    page: number;
    totalPages: number;
    total: number;
    limit: number;
    setPage: (page: number) => void;
    setLimit: (limit: number) => void;
  };
  /**
   * Controlled filter state for the status/source controls. Both narrow the
   * HISTORY QUERY rather than these rows, so the caller applies them - the table
   * only renders the controls, keeping them attached to the list they filter.
   */
  filters?: DataTableFilterState;
  onFiltersChange?: (next: DataTableFilterState) => void;
  onClearFilters?: () => void;
  facets?: ReadonlyArray<DataTableFacetControl>;
}

export const HealthCheckRunsTable: React.FC<HealthCheckRunsTableProps> = ({
  runs,
  loading,
  filtered = false,
  ranged = false,
  environmentLabels,
  subjects,
  onRowSelect,
  selectedRunId,
  pagination,
  filters,
  onFiltersChange,
  onClearFilters,
  facets,
}) => {
  const envNameById = new Map(
    environmentLabels.map((e) => [e.id, e.name]),
  );

  // Keep previous runs during a refetch to prevent layout shift, and dim them
  // while stale (see useKeptPrevious).
  const { data: displayRuns, isStale } = useKeptPrevious({
    data: runs,
    isFetching: loading,
  });

  const showCheck = subjects?.showCheck !== false;
  const showReason = runs.some((run) => runReason(run) !== undefined);

  // What a run is called: the check it belongs to, else the system (a page
  // about one check), else, where neither is shown (a drawer about one check
  // on one system), the time it ran.
  const nameColumn = (): ListColumns<HealthCheckRunDetailed>["name"] => {
    if (!subjects) {
      return {
        id: "timestamp",
        nameOf: "Time",
        width: "11rem",
        text: (run) => formatDateTime(run.timestamp),
      };
    }
    if (showCheck) {
      return {
        id: "check",
        nameOf: "Health check",
        text: (run) => runSubjectLabels({ run, systemNames: subjects.systemNames }).check,
        to: (run) =>
          run.configurationName
            ? resolveRoute(healthcheckRoutes.routes.edit, { configId: run.configurationId })
            : undefined,
      };
    }
    return {
      id: "system",
      nameOf: "System",
      text: (run) => runSubjectLabels({ run, systemNames: subjects.systemNames }).system,
      to: (run) =>
        subjects.systemNames.has(run.systemId)
          ? resolveRoute(catalogRoutes.routes.systemDetail, { systemId: run.systemId })
          : undefined,
    };
  };

  // The runs are server-paginated (sortOrder: "desc"), so the table never
  // sorts: a client-side sort would only reorder the visible page.
  const columns: ListColumns<HealthCheckRunDetailed> = {
    status: {
      id: "status",
      value: (run) => {
        const { status, word } = runOutcome(run);
        return { status, word };
      },
    },
    name: nameColumn(),
    facts: [
      // What failed, where and why, in full: the list answers it without
      // opening the run. Blank for a passing run.
      ...(showReason
        ? [
            {
              id: "reason",
              header: "Reason",
              priority: "high",
              card: true,
              width: "18rem",
              cell: (run: HealthCheckRunDetailed) => {
                const text = runReason(run);
                return text ? (
                  <span className="line-clamp-3 text-foreground [overflow-wrap:anywhere]" title={text}>
                    {text}
                  </span>
                ) : undefined;
              },
            } as const,
          ]
        : []),
      ...(subjects && showCheck
        ? [
            {
              id: "system",
              header: "System",
              priority: "high",
              card: true,
              width: "10rem",
              cell: (run: HealthCheckRunDetailed) => {
                const { system } = runSubjectLabels({ run, systemNames: subjects.systemNames });
                return subjects.systemNames.has(run.systemId) ? (
                  <Link
                    to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: run.systemId })}
                    className={cn(linkClass, "inline-block max-w-full", touchHitArea)}
                    title={system}
                  >
                    {/* Clamped in here: it would cut off the touch area too. */}
                    <span className="line-clamp-2">{system}</span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{system}</span>
                );
              },
            } as const,
          ]
        : []),
      ...(subjects
        ? [
            timeColumn<HealthCheckRunDetailed>({
              id: "started",
              header: "Time",
              value: (run) => run.timestamp,
            }),
          ]
        : []),
      {
        id: "environment",
        header: "Environment",
        priority: "low",
        card: true,
        width: "9rem",
        cell: (run) => (
          <RunEnvironmentChip
            showEmpty
            environmentId={run.environmentId}
            label={
              run.environmentId ? envNameById.get(run.environmentId) : undefined
            }
          />
        ),
      },
      {
        id: "source",
        header: "Location",
        priority: "low",
        card: false,
        width: "9rem",
        cell: (run) => (
          <RunSourceChip sourceId={run.sourceId} sourceLabel={run.sourceLabel} />
        ),
      },
    ],
  };

  return (
    <>
      <DataTable
        noun={{ singular: "run", plural: "runs" }}
        data={displayRuns}
        columns={columns}
        getRowId={(run) => run.id}
        // Status and source are applied SERVER-side (they narrow the history
        // query, and "failing" collapses degraded+unhealthy, which no single row
        // value expresses), so they arrive as controls with no row accessor -
        // rendered in the table's own bar, applied by the caller.
        facets={facets}
        filters={filters}
        onFiltersChange={onFiltersChange}
        onClearFilters={onClearFilters}
        searchable={false}
        sortable={false}
        onRowClick={onRowSelect}
        getRowProps={(run) => ({
          selected: run.id === selectedRunId,
          className: cn(isStale && "opacity-50"),
        })}
        emptyState={
          // Only surface the empty message once loading settles; during the
          // initial load the table shows just its header (no empty flash).
          loading ? undefined : (
            <RunsEmptyState
              filtered={filtered}
              ranged={ranged}
              {...(onClearFilters ? { onClear: onClearFilters } : {})}
            />
          )
        }
      />
      {pagination && pagination.totalPages > 1 && (
        <div className="mt-4">
          <Pagination
            noun={{ singular: "run", plural: "runs" }}
            page={pagination.page}
            totalPages={pagination.totalPages}
            onPageChange={pagination.setPage}
            total={pagination.total}
            limit={pagination.limit}
            onPageSizeChange={pagination.setLimit}
            showTotal
            showPageSize
          />
        </div>
      )}
    </>
  );
};
