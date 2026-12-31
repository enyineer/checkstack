import React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { readyData, useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  Button,
  DataTableFilterBar,
  QueryErrorState,
  useDataTableFilters,
  usePagination,
  usePaginationSync,
} from "@checkstack/ui";
import {
  runFacetIds,
  RUN_FACET_ID,
  runServerFilterInput,
  runSourceControl,
  runSourceFilterInput,
  runStatusFilterInput,
  runSubjectControl,
  runSubjectFilterInput,
  runVerdictControl,
} from "./runFilters.logic";
import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  healthcheckRoutes,
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import {
  HealthCheckRunsTable,
  type HealthCheckRunDetailed,
} from "./HealthCheckRunsTable";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { useAwaitsAnswer, useRunsRange } from "../hooks/useRunsRange";

/**
 * A run list across checks or of ONE check (`configurationId`), newest first,
 * with full result data. Each row names its health check and system (never
 * their ids). A manager surface - the page only shows it to callers with the
 * manage capability (global manage, a team grant on a check, or manage on a
 * system), which is what the backend's handler-side scope of
 * `getDetailedHistory` authorizes.
 */
const PAGE_PARAM = "page";
const PageParamSchema = z.coerce.number().int().min(1);

/** The 1-based page in `?page=`, or 1 when it is missing or not a page. */
function pageFromParam(raw: string | null): number {
  const parsed = PageParamSchema.safeParse(raw ?? undefined);
  return parsed.success ? parsed.data : 1;
}

export const HealthCheckRunsPanel: React.FC<{
  /** Only the runs of this check (the check's own Runs page). */
  configurationId?: string;
}> = ({ configurationId }) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  const navigate = useNavigate();
  // The page lives in the URL, so Back from an opened run returns to it.
  const [searchParams, setSearchParams] = useSearchParams();
  const urlPage = pageFromParam(searchParams.get(PAGE_PARAM));
  const pagination = usePagination({ defaultLimit: 25, defaultPage: urlPage });
  React.useEffect(() => {
    if (pagination.page === urlPage) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (pagination.page === 1) next.delete(PAGE_PARAM);
        else next.set(PAGE_PARAM, String(pagination.page));
        return next;
      },
      { replace: true },
    );
  }, [pagination.page, urlPage, setSearchParams]);
  // Names for the run rows' environment chips, resolved from EVERY
  // environment in the instance so an unassigned-but-existing environment
  // still shows its name.
  const { environmentLabels, isLoading: environmentLabelsLoading } =
    useEnvironmentLabels();
  // System names for the System column (the same query, and key, the index
  // page issues: it dedupes).
  // `readyData`: row labels only (a run of an unknown system shows its fallback).
  const systemsQuery = catalogClient.listSystems.useGatedQuery({});
  const systems = readyData(systemsQuery)?.systems;
  const systemNames = React.useMemo(
    () => new Map((systems ?? []).map((system) => [system.id, system.name])),
    [systems],
  );

  // The time range of the top bar, and the same filters as a check's run
  // history page, all applied by the server so the total and every page agree.
  // URL-backed, so a link to "the failing runs" reopens filtered.
  const satelliteClient = usePluginClient(SatelliteApi);
  const satellites = readyData(satelliteClient.listSatellites.useGatedQuery({}))?.satellites ?? [];
  const filters = useDataTableFilters({ facetIds: runFacetIds });
  const range = useRunsRange({ onChange: () => pagination.setPage(1) });
  const sourceFilter = runSourceFilterInput({ filters: filters.state });
  const statusFilter = runStatusFilterInput({ filters: filters.state });
  const { verdictFilter } = runServerFilterInput({ filters: filters.state });
  const clearFilters = () => {
    filters.clear();
    pagination.setPage(1);
  };
  const acrossChecks = configurationId === undefined;
  // The page across all checks has the environment switch; a check's own does not.
  const { environmentId, explicit } = useGlobalScope();
  const environmentFilter = acrossChecks ? environmentId : undefined;
  // Another environment is another list: start at its first page. The default
  // environment arrives a moment after the page, which nobody chose.
  const chosenEnvironment = explicit.environment ? environmentFilter : undefined;
  const lastChosenEnvironment = React.useRef(chosenEnvironment);
  const { setPage } = pagination;
  React.useEffect(() => {
    if (lastChosenEnvironment.current === chosenEnvironment) return;
    lastChosenEnvironment.current = chosenEnvironment;
    setPage(1);
  }, [chosenEnvironment, setPage]);
  // `readyData`: the check filter's options only (no filter for a caller who
  // cannot list checks).
  const configurations = readyData(
    healthCheckClient.getConfigurations.useGatedQuery({}, { enabled: acrossChecks }),
  )?.configurations;
  const facets = [
    runVerdictControl,
    ...(acrossChecks && configurations && configurations.length > 0
      ? [runSubjectControl({ id: RUN_FACET_ID.check, label: "Health check", subjects: configurations })]
      : []),
    runSubjectControl({ id: RUN_FACET_ID.system, label: "System", subjects: systems ?? [] }),
    runSourceControl({ satellites }),
  ];

  const asked = {
    ...runSubjectFilterInput({ filters: filters.state }),
    ...(configurationId ? { configurationId } : {}),
    ...(environmentFilter ? { environmentId: environmentFilter } : {}),
    sourceFilter,
    statusFilter,
    verdictFilter,
    limit: pagination.limit,
    offset: pagination.offset,
    sortOrder: "desc" as const,
  };
  const runsQuery = healthCheckClient.getDetailedHistory.useGatedQuery(
    { ...asked, startDate: range.startDate, endDate: range.endDate },
    { keepPrevious: true },
  );
  const waiting = useAwaitsAnswer({
    read: runsQuery,
    asked: JSON.stringify({ ...asked, range: range.key }),
  });
  const data = waiting ? undefined : readyData(runsQuery);
  usePaginationSync(pagination, data?.total);

  const runs: HealthCheckRunDetailed[] = data?.runs ?? [];

  if (runsQuery.state === "denied") return null;
  // A failed read is never shown as "No runs yet".
  if (runsQuery.state === "error") {
    return (
      <QueryErrorState
        error={runsQuery.error}
        onRetry={() => void runsQuery.refetch()}
        resource="runs"
      />
    );
  }
  // The rows name their system: a failed systems read is shown, not papered
  // over with placeholder names.
  if (systemsQuery.state === "error") {
    return (
      <QueryErrorState
        error={systemsQuery.error}
        onRetry={() => void systemsQuery.refetch()}
        resource="systems"
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <DataTableFilterBar
          filters={filters.state}
          onFiltersChange={(next) => {
            filters.setState(next);
            pagination.setPage(1);
          }}
          facets={facets}
          noun={{ singular: "run", plural: "runs" }}
          searchable={false}
        />
        {filters.active && (
          <Button
            variant="ghost"
            size="sm"
            onClick={clearFilters}
          >
            Clear filters
          </Button>
        )}
      </div>
    <HealthCheckRunsTable
      runs={runs}
      // Hold the rows until the names resolve: a run whose environment or
      // system is merely still loading must never flash a wrong label.
      loading={
        waiting ||
        environmentLabelsLoading ||
        systemsQuery.state === "loading"
      }
      environmentLabels={environmentLabels}
      subjects={{ systemNames, showCheck: acrossChecks }}
      pagination={pagination}
      filtered={filters.active}
      ranged
      onClearFilters={clearFilters}
      onRowSelect={(run) =>
        navigate(
          resolveRoute(healthcheckRoutes.routes.historyRun, {
            systemId: run.systemId,
            configId: run.configurationId,
            runId: run.id,
          }),
        )
      }
    />
    </div>
  );
};
