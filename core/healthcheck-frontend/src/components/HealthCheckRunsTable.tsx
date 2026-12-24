import React from "react";
import {
  Pagination,
  Card,
  DataTable,
  type ListColumns,
  type DataTableFacetControl,
  type DataTableFilterState,
  useKeptPrevious,
  cn,
  formatDateTime,
  linkClass,
  timeColumn,
  useDateFormatters,
  NoValue,
} from "@checkstack/ui";
import { Satellite, Server, Layers } from "lucide-react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { decidingRuleText } from "./run-viewer.logic";
import { runSubjectLabels } from "./run-subjects.logic";
import { runStatusWord, statusToKind } from "./healthcheckDisplay.logic";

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
   * history) omit it; the table never reads it, and detail views fetch the
   * full run via `getRunById`.
   */
  result?: Record<string, unknown>;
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
  emptyMessage?: string;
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
  emptyMessage = "No health check runs found.",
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
  const showDecidedBy = runs.some(
    (run) => run.result !== undefined && decidingRuleText(run),
  );

  // What a run is called: the check it belongs to, else the system (a page
  // about one check), else, where neither is shown (a drawer about one check
  // on one system), the time it ran.
  const nameColumn = (): ListColumns<HealthCheckRunDetailed>["name"] => {
    if (!subjects) {
      return {
        id: "timestamp",
        nameOf: "Started",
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
      value: (run) => ({
        status: statusToKind({ status: run.status }),
        word: runStatusWord({ status: run.status }),
      }),
    },
    name: nameColumn(),
    facts: [
      ...(subjects && showCheck
        ? [
            {
              id: "system",
              header: "System",
              priority: "high",
              card: true,
              width: "12rem",
              cell: (run: HealthCheckRunDetailed) => {
                const { system } = runSubjectLabels({ run, systemNames: subjects.systemNames });
                return subjects.systemNames.has(run.systemId) ? (
                  <Link
                    to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId: run.systemId })}
                    className={cn(linkClass, "line-clamp-2")}
                    title={system}
                  >
                    {system}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{system}</span>
                );
              },
            } as const,
          ]
        : []),
      {
        id: "environment",
        header: "Environment",
        priority: "medium",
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
      // The rule (or transport error) that decided a non-passing run, when the
      // list carries results (the manager Runs tab); blank for passing runs.
      ...(showDecidedBy
        ? [
            {
              id: "decidedBy",
              header: "Decided by",
              priority: "low",
              card: false,
              width: "14rem",
              cell: (run: HealthCheckRunDetailed) => {
                const text = decidingRuleText(run);
                return text ? (
                  <span className="line-clamp-2 text-muted-foreground" title={text}>
                    {text}
                  </span>
                ) : undefined;
              },
            } as const,
          ]
        : []),
      ...(subjects
        ? [
            timeColumn<HealthCheckRunDetailed>({
              id: "started",
              header: "Started",
              value: (run) => run.timestamp,
            }),
          ]
        : []),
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
            <Card className="p-6 text-center text-xs text-muted-foreground">
              {emptyMessage}
            </Card>
          )
        }
      />
      {pagination && pagination.totalPages > 1 && (
        <div className="mt-4">
          <Pagination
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
