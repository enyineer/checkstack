import { useEffect, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router";
import {
  readyData,
  usePluginClient,
  useQueryClient,
  useGlobalScope,
  wrapInSuspense,
  accessApiRef,
  useApi,
} from "@checkstack/frontend-api";
import { HealthCheckApi } from "../api";
import {
  type HealthCheckConfiguration,
  healthcheckRoutes,
  healthCheckAccess,
  healthCheckResourceTypes,
  healthStatusAlertType,
  healthChecksIndexLegacyTarget,
  pluginMetadata as healthcheckPluginMetadata,
} from "@checkstack/healthcheck-common";
import { FollowButton } from "@checkstack/notification-frontend";
import { CatalogApi, catalogResourceTypes } from "@checkstack/catalog-common";
import { Tip, TipBanner } from "@checkstack/tips-frontend";
import {
  HealthCheckList,
  HealthCheckListSkeleton,
} from "../components/HealthCheckList";
import {
  healthCheckFacetIds,
  healthCheckSystemControl,
  selectedSystemId,
} from "../components/healthCheckFacets";
import { HealthCheckRunsPanel } from "../components/HealthCheckRunsPanel";
import {
  Button,
  useConfirm,
  ListEmptyState,
  QueryErrorState,
  PageLayout,
  TabPanel,
  Tabs,
  useDataTableFilters,
  QueryBoundary,
  type QueryBoundaryQuery,
} from "@checkstack/ui";
import { Activity, Plus, ExternalLink } from "lucide-react";
import {
  APP_DOC_SLUGS,
  SYSTEM_FILTER_ALIAS_PARAM,
  docsPath,
  readSystemFilter,
  resolveRoute,
  writeSystemFilter,
} from "@checkstack/common";
import {
  countFailingChecks,
  healthCheckTabFromSearch,
  rollupByCheck,
  type HealthCheckTab,
} from "./healthChecksIndex.logic";
import { createHealthCheckGate } from "../create-gate";
import { healthCheckContract } from "@checkstack/healthcheck-common";

/**
 * In-app deep-link to the Health checks concept page (same-origin Starlight
 * build served at `/checkstack/*`). Slug is centralised in `APP_DOC_SLUGS` and
 * guarded against renames by `docs-links.test.ts`.
 */
const DOCS_HEALTH_CHECKS = docsPath(APP_DOC_SLUGS.healthChecks);

/** Inline "Learn more" link to the health-checks concept docs. */
const HealthCheckLearnMore = () => (
  <a
    href={DOCS_HEALTH_CHECKS}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:no-underline"
  >
    Learn more
    <ExternalLink className="h-3 w-3" />
  </a>
);

/**
 * Shape of the `healthcheck.getConfigurations` query output. Threaded
 * through the optimistic pause/resume patches so cache reads/writes
 * match the loader's surface.
 */
type ConfigurationsQueryData = {
  configurations: HealthCheckConfiguration[];
};

/**
 * The Health checks index (Monitors > Health checks) with two tabs:
 *
 * - Checks: every check with its current status (worst over the systems it
 *   runs on, in the selected environment), for anyone who may read checks.
 *   Read-only callers get the secret-redacted list and no row actions.
 * - Runs: the run history across checks (manage capability).
 *
 * `/health-checks/runs` opens the Runs tab. The platform notification
 * defaults live in Settings > Platform > Health checks; the old
 * `?tab=configure` redirects there.
 */
const HealthChecksPageContent = ({
  routeTab,
}: {
  /** The tab the current route stands for (the Runs route opens on Runs). */
  routeTab: HealthCheckTab;
}) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  const queryClient = useQueryClient();
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // Filter state lives in the URL, so a filtered view is shareable and comes
  // back intact from a check's editor. The bar is rendered by the page rather
  // than by the table because the SYSTEM dimension is applied server-side (see
  // below) - a mix the table cannot own on its own.
  const filters = useDataTableFilters({ facetIds: healthCheckFacetIds });
  const { allowed: canRead, loading: readLoading } = accessApi.useAccess(
    healthCheckAccess.configuration.read,
  );
  // Surface gate: matches the route guard's `manageCapability`. A team-scoped
  // user (a create-capability grant, or a per-config team grant) has no GLOBAL
  // read rule, so gating the page on `canRead` alone showed them "Access denied"
  // even though the route let them in. `useCanAccessType` resolves the same
  // capability the route uses, so the page and the route agree. `parentType`
  // additionally admits SYSTEM managers (the catalog's "Manage health checks"
  // link lands here with a ?system= filter).
  const { allowed: canManageSurface, loading: surfaceLoading } =
    accessApi.useCanAccessType({
      accessRule: healthCheckAccess.configuration.manage,
      objectType: healthCheckResourceTypes.configuration,
      parentType: catalogResourceTypes.system,
    });
  // Config-PLANE capability (no parentType): may the caller read/list
  // configurations at all? `getConfigurations` is listFilter-gated on healthcheck
  // grants - for a PURE system manager it is a guaranteed 403, so the list
  // query below only runs for config-plane callers and the system-filtered
  // view renders from `getSystemConfigurations` (system-read gated) instead.
  const { allowed: hasConfigCapability, loading: configCapabilityLoading } =
    accessApi.useCanAccessType({
      accessRule: healthCheckAccess.configuration.manage,
      objectType: healthCheckResourceTypes.configuration,
    });
  const configPlaneReader = canRead || hasConfigCapability;
  const accessLoading =
    readLoading || surfaceLoading || configCapabilityLoading;
  // Create: the global rule, a team creator grant, or MANAGE on a system
  // (the editor saves through the system-gated `createAndAssign`).
  const { allowed: canManage } = accessApi.useGateAccess(createHealthCheckGate);
  const scope = useGlobalScope();

  const visibleTabs = useMemo(() => {
    const tabs = new Set<HealthCheckTab>(["checks"]);
    if (canManageSurface) tabs.add("runs");
    return tabs;
  }, [canManageSurface]);
  const tab = healthCheckTabFromSearch({
    searchParams,
    fallback: routeTab,
    visible: visibleTabs,
  });
  const changeTab = (next: string) => {
    if (next === "runs") {
      navigate(resolveRoute(healthcheckRoutes.routes.history));
      return;
    }
    navigate(resolveRoute(healthcheckRoutes.routes.config));
  };

  // The former Configure tab moved to Settings: a canonical page always wins
  // over a redirect rule, so the page forwards `?tab=configure` itself.
  useEffect(() => {
    const target = healthChecksIndexLegacyTarget({ search: searchParams });
    if (target) navigate(target, { replace: true });
  }, [searchParams, navigate]);

  // Delete modal state
  const confirm = useConfirm();

  // Mirrors oRPC's `generateOperationKey([path], { type, input })` for
  // the parameterless `getConfigurations` loader. Captured in a memo so
  // the pause/resume optimistic patches address the exact same cache
  // entry the loader writes. See `docs/frontend/optimistic-updates.md`
  // for the query-key contract.
  const configurationsQueryKey = useMemo(
    () =>
      [
        ["healthcheck", "getConfigurations"],
        { input: {}, type: "query" },
      ] as const,
    [],
  );

  // Fetch configurations with useQuery. Gated on config-plane capability:
  // for a pure system manager the listFilter-filtered proc is a guaranteed 403
  // (they hold no healthcheck grants), and their view is the system-filtered
  // one below anyway.
  const configurationsQuery = healthCheckClient.getConfigurations.useGatedQuery(
    {},
    { enabled: configPlaneReader },
  );
  const configurationsData = readyData(configurationsQuery);

  // Fetch strategies with useQuery (type-scoped on the healthcheck type -
  // same config-plane gate as the list; the strategy filter/labels degrade
  // gracefully to raw ids without it).
  const strategiesData = readyData(
    healthCheckClient.getStrategies.useGatedQuery({}, { enabled: configPlaneReader }),
  );
  const strategies = useMemo(() => strategiesData ?? [], [strategiesData]);

  const configurations = useMemo(
    () => configurationsData?.configurations ?? [],
    [configurationsData],
  );

  // When a system filter is active, the list renders DIRECTLY from
  // `getSystemConfigurations` (full configuration objects, authorized by
  // system READ) instead of intersecting with `getConfigurations`. This is
  // what makes the catalog's per-system wayfinding link work for a pure
  // system manager, whose `getConfigurations` is empty/forbidden - an
  // intersection would always come up empty for them.
  const systemId = selectedSystemId({ filters: filters.state });
  const systemFilterActive = systemId !== undefined;
  const systemConfigsQuery =
    healthCheckClient.getSystemConfigurations.useGatedQuery(
      { systemId: systemId ?? "" },
      { enabled: systemFilterActive },
    );

  // Systems list for the "assigned to system X" filter and the status
  // rollup. Lazily loaded: only once there are configurations (so a fresh
  // install with no checks doesn't ping the catalog backend), or immediately
  // when a system filter is already in the URL (to resolve its display name).
  // `readyData`: the system filter's options and the status rollup's ids.
  const systemsQuery = catalogClient.listSystems.useGatedQuery(
    {},
    {
      enabled:
        (configPlaneReader && configurations.length > 0) || systemFilterActive,
    },
  );
  // Memoised because it feeds the facet-control memo below: a fresh `[]` on
  // every render would rebuild the controls (and so the whole bar) each time.
  const systemsData = readyData(systemsQuery);
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const systemIds = useMemo(
    () => systems.map((system) => system.id),
    [systems],
  );

  // Current per-check status: one bulk read over the visible systems, rolled
  // up per check (worst status across its systems) in the selected
  // environment.
  // The matrix is a STATUS read (`healthcheck.status.read`, keyed by system),
  // a different rule from the configuration list this page is gated on. The
  // gate is derived from the procedure, so a team-scoped user (a grant on some
  // systems, no global rule) gets the statuses of the systems they can read;
  // a caller with neither gets no status column instead of a 403. A global-only
  // `useAccess` check here hid every status (and the Systems count) from team
  // users.
  const matrixQuery = healthCheckClient.getBulkSystemHealthMatrix.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );
  const matrixData = readyData(matrixQuery);
  const rollups = useMemo(
    () =>
      rollupByCheck({
        matrix: matrixData?.statuses ?? {},
        environmentId: scope.environmentId,
      }),
    [matrixData, scope.environmentId],
  );
  // A failed status read is never shown as "0 failing": the count is unknown.
  // The systems read feeds the matrix's ids: when it fails, no status is
  // known either (an empty id list would roll up to "nothing failing").
  const statusFailure =
    matrixQuery.state === "error"
      ? matrixQuery
      : systemsQuery.state === "error"
        ? systemsQuery
        : undefined;
  const statusFailed = statusFailure !== undefined;

  // The rows to hand the table: system-scoped when that filter is active (the
  // server applies it by swapping the data source), otherwise everything. The
  // table applies search / strategy / status itself.
  const systemConfigurations = readyData(systemConfigsQuery);
  // The list's source: system-scoped when that filter is active.
  const listReads: Record<"system" | "all", QueryBoundaryQuery<unknown>> = {
    system: systemConfigsQuery,
    all: configurationsQuery,
  };
  const listedConfigurations = useMemo(
    () =>
      systemFilterActive ? (systemConfigurations ?? []) : configurations,
    [systemFilterActive, systemConfigurations, configurations],
  );

  // The one dimension no column owns: it has nothing on the row to read,
  // because selecting a system changes WHICH rows are fetched.
  const systemControl = useMemo(
    () => healthCheckSystemControl({ systems }),
    [systems],
  );

  // `?systemId=<id>` is an alias of the canonical `?system=<id>` facet: move it
  // onto the facet so the filter chip shows and can be removed.
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- a one-shot URL alias rewrite (returns early once the alias is gone), not form state; nothing the user edits is reset.
  useEffect(() => {
    if (!searchParams.has(SYSTEM_FILTER_ALIAS_PARAM)) return;
    setSearchParams(
      writeSystemFilter({
        searchParams,
        systemId: readSystemFilter({ searchParams }),
      }),
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  // Handle ?action=create URL parameter (from command palette)
  useEffect(() => {
    if (searchParams.get("action") === "create" && canManage) {
      // Clear the URL param and navigate to the create flow
      searchParams.delete("action");
      setSearchParams(searchParams, { replace: true });
      navigate(resolveRoute(healthcheckRoutes.routes.create));
    }
  }, [searchParams, canManage, setSearchParams, navigate]);

  // Mutations
  const deleteMutation = healthCheckClient.deleteConfiguration.useMutation({
    toast: { fail: "Failed to delete health check" },
  });

  // Mutation: Pause configuration — optimistic.
  //
  // Toggle, low risk; same four-step pattern as `markAsRead` on the
  // notifications page (see `docs/frontend/optimistic-updates.md`):
  // 1. onMutate flips `paused: true` on the matching row in the cache.
  // 2. onError rolls back from the snapshot, then surfaces a toast.
  // 3. onSettled invalidates so server truth settles in either branch.
  // 4. No success toast — the row's pause badge IS the feedback.
  const pauseMutation = healthCheckClient.pauseConfiguration.useMutation<{
    previous: ConfigurationsQueryData | undefined;
  }>({
    toast: { fail: "Failed to pause health check" },
    onMutate: async ({ id: configId }) => {
      await queryClient.cancelQueries({ queryKey: configurationsQueryKey });
      const previous = queryClient.getQueryData<ConfigurationsQueryData>(
        configurationsQueryKey,
      );
      if (previous) {
        queryClient.setQueryData<ConfigurationsQueryData>(
          configurationsQueryKey,
          {
            ...previous,
            configurations: previous.configurations.map((c) =>
              c.id === configId ? { ...c, paused: true } : c,
            ),
          },
        );
      }
      return { previous };
    },
    onError: (_error, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(configurationsQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: configurationsQueryKey,
      });
    },
  });

  // Mutation: Resume configuration — optimistic. Mirror of `pause`
  // with `paused: false`. See `pauseMutation` above for the contract.
  const resumeMutation = healthCheckClient.resumeConfiguration.useMutation<{
    previous: ConfigurationsQueryData | undefined;
  }>({
    toast: { fail: "Failed to resume health check" },
    onMutate: async ({ id: configId }) => {
      await queryClient.cancelQueries({ queryKey: configurationsQueryKey });
      const previous = queryClient.getQueryData<ConfigurationsQueryData>(
        configurationsQueryKey,
      );
      if (previous) {
        queryClient.setQueryData<ConfigurationsQueryData>(
          configurationsQueryKey,
          {
            ...previous,
            configurations: previous.configurations.map((c) =>
              c.id === configId ? { ...c, paused: false } : c,
            ),
          },
        );
      }
      return { previous };
    },
    onError: (_error, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(configurationsQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: configurationsQueryKey,
      });
    },
  });

  const handleCreate = () => {
    navigate(resolveRoute(healthcheckRoutes.routes.create));
  };

  const handleEdit = (config: HealthCheckConfiguration) => {
    navigate(
      resolveRoute(healthcheckRoutes.routes.edit, { configId: config.id }),
    );
  };

  const handleDelete = async (id: string) => {
    const target = configurations.find((c) => c.id === id);
    const systemCount = rollups?.get(id)?.systemCount;
    const stopsOn =
      systemCount === undefined
        ? "every system it runs on"
        : systemCount === 0
          ? "no systems"
          : `${systemCount} ${systemCount === 1 ? "system" : "systems"}`;
    const confirmed = await confirm({
      title: target ? `Delete "${target.name}"?` : "Delete health check",
      description: `It stops running on ${stopsOn}. Its past runs are deleted too. This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const pausedIds = useMemo(
    () => new Set(configurations.filter((c) => c.paused).map((c) => c.id)),
    [configurations],
  );
  const failing = countFailingChecks({ rollups, pausedIds });
  // While the list is empty its empty state carries the ONE "New health
  // check" button (as on every other list): no second one in the header.
  const listEmpty =
    !systemFilterActive &&
    configurationsQuery.state === "ready" &&
    configurations.length === 0;

  return (
    <PageLayout
      title="Health checks"
      subtitle="Scheduled probes that decide whether your systems are up"
      loading={accessLoading}
      allowed={canRead || canManageSurface}
      actions={
        <div className="flex gap-2">
          <FollowButton everything alertType={healthStatusAlertType} />
          {tab === "checks" && (
          <>
            {canManage && !listEmpty && (
              <Tip
                plugin={healthcheckPluginMetadata}
                id="create"
                // The button is already gated (createHealthCheckGate); the tip shows to
                // anyone who may use the create surface.
                gate={{ procedure: healthCheckContract.createAndAssign, surface: true }}
                title="Health checks bring systems to life"
                description={
                  <>
                    Each check decides what healthy means for your systems: an
                    HTTP endpoint returning 200, a TCP port being open, a
                    Postgres query succeeding. Failed checks change the
                    system's status and notify followers. They do not open
                    incidents.{" "}
                    <HealthCheckLearnMore />
                  </>
                }
                side="bottom"
                align="end"
              >
                <Button onClick={handleCreate}>
                  <Plus className="h-4 w-4" /> New health check
                </Button>
              </Tip>
            )}
          </>
          )}
        </div>
      }
    >
      {visibleTabs.size > 1 && (
        <Tabs
          items={[
            {
              id: "checks",
              label: "Checks",
              count:
                configPlaneReader &&
                !statusFailed &&
                configurationsQuery.state === "ready"
                  ? { problems: failing, total: configurations.length }
                  : undefined,
            },
            ...(visibleTabs.has("runs") ? [{ id: "runs", label: "Runs" }] : []),
          ]}
          activeTab={tab}
          onTabChange={changeTab}
        />
      )}

      <TabPanel id="runs" activeTab={tab}>
        <HealthCheckRunsPanel />
      </TabPanel>

      <TabPanel id="checks" activeTab={tab} className="space-y-4">
      {/* The empty state already explains what a health check is. */}
      {configurations.length > 0 && (
        <TipBanner
          plugin={healthcheckPluginMetadata}
          id="config.intro"
          gate={{ open: "Explains the concept; suggests no action." }}
          title="What health checks do"
          description={
            <>
              A health check is a probe that runs on a schedule and decides whether
              one of your systems is healthy. Failing checks change that system's
              status and notify followers, but they do not open incidents. <HealthCheckLearnMore />
            </>
          }
        />
      )}

      {statusFailure?.state === "error" && (
        <QueryErrorState
          error={statusFailure.error}
          onRetry={() => void statusFailure.refetch()}
          resource="health check status"
        />
      )}

      <QueryBoundary
        // The boundary owns the ladder (denied, error, empty) of whichever
        // read feeds the list.
        query={systemFilterActive ? listReads.system : listReads.all}
        resource="health checks"
        loading={<HealthCheckListSkeleton />}
        isEmpty={() => !systemFilterActive && configurations.length === 0}
        empty={({ scope }) => (
        <ListEmptyState
          resource="health checks"
          // A filtered list (team grants) that is empty is "none you can
          // see", never a global "no health checks yet".
          scope={scope}
          icon={<Activity className="h-10 w-10" />}
          description="Choose what to check (for example a website), add its address, then pick the system it belongs to."
          actions={
            canManage ? (
              <Button onClick={handleCreate}>
                <Plus className="h-4 w-4" /> New health check
              </Button>
            ) : undefined
          }
        />
        )}
      >
        {() => (
        <div className="flex flex-col gap-4">
          <HealthCheckList
            // The FULL set: the table owns search, strategy and status. Only the
            // system dimension is applied before this point, by swapping the
            // data source (it is authorized by system READ).
            configurations={listedConfigurations}
            rollups={rollups}
            strategies={strategies}
            filters={filters.state}
            onFiltersChange={filters.setState}
            onClearFilters={filters.clear}
            facets={[systemControl]}
            onEdit={handleEdit}
            onDelete={(id) => void handleDelete(id)}
            onPause={(id) => pauseMutation.mutate({ id })}
            onResume={(id) => resumeMutation.mutate({ id })}
            // "Nothing here yet" is handled above, before the table renders, so
            // an empty row set at this point always means the filters excluded
            // everything.
            noResultsState={
              <ListEmptyState
                resource="health checks"
                description="No health checks match the current search or filters."
                actions={
                  filters.active ? (
                    <Button variant="secondary" onClick={filters.clear}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        </div>
        )}
      </QueryBoundary>
      </TabPanel>

    </PageLayout>
  );
};

function ChecksRoute() {
  return <HealthChecksPageContent routeTab="checks" />;
}

function RunsRoute() {
  return <HealthChecksPageContent routeTab="runs" />;
}

/** `/health-checks`: the index, Checks tab. */
export const HealthChecksPage = wrapInSuspense(ChecksRoute);

/** `/health-checks/runs`: the same index, opened on the Runs tab. */
export const HealthCheckRunsPage = wrapInSuspense(RunsRoute);
