import React, { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Plus } from "lucide-react";
import {
  readyData,
  useGlobalScopeOptional,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import {
  CatalogApi,
  catalogCreateSystemHref,
  useCatalogEntryActions,
  type CatalogHealthStatuses,
} from "@checkstack/catalog-common";
import {
  AccessDenied,
  Button,
  ListEmptyState,
  PageLayout,
  SegmentedControl,
  Skeleton,
  QueryBoundary,
} from "@checkstack/ui";
import { FollowStatesProvider } from "@checkstack/notification-frontend";
import { catalogFollowRefs } from "../browse/catalogFollows.logic";
import { useCatalogBrowseState } from "../../hooks/useCatalogBrowseState";
import { CatalogBrowseToolbar } from "../browse/CatalogBrowseToolbar";
import { CatalogGroupSection } from "../browse/CatalogGroupSection";
import { CatalogBrowseHealth } from "../browse/CatalogBrowseHealth";
import { CatalogBrowseDataBoundary } from "../browse/CatalogBrowseDataBoundary";
import {
  buildBrowseModel,
  collectTagOptions,
  filterManagementLists,
} from "../browse/filterEntities.logic";
import { healthStatusesEqual } from "../browse/healthStatuses.logic";
import { hasCatalogFilters } from "../browse/browseState.logic";
import { CatalogManagement } from "../manage/CatalogManagement";
import { CoverageFilterBar } from "./CoverageFilterBar";
import {
  filterSystemsByIds,
  parseCoverageFilter,
  withoutCoverageFilter,
} from "./coverageFilter.logic";
import { SystemsTable } from "./SystemsTable";
import { NoSystemsEmptyState } from "./NoSystemsEmptyState";
import { SystemPreviewDrawer } from "./SystemPreviewDrawer";
import {
  buildSystemsTableRows,
  overlayVerdicts,
  parseSystemsView,
  SYSTEMS_PARAM,
  type SystemsView,
} from "./systemsTable.logic";

const VIEW_OPTIONS: readonly { value: SystemsView; label: string }[] = [
  { value: "table", label: "Table" },
  { value: "grouped", label: "Grouped" },
];

/** The browse half of the Systems page: table (default) or grouped list. */
const SystemsBrowse: React.FC<{
  showCreate: boolean;
}> = ({ showCreate }) => {
  const catalogClient = usePluginClient(CatalogApi);
  const entitiesQuery = catalogClient.getEntities.useGatedQuery({});
  // The catalog renders inside the QueryBoundary below (ready data only); this
  // view of the data feeds the memoized models it renders from.
  const data = readyData(entitiesQuery);
  const entitiesScope =
    entitiesQuery.state === "ready" ? entitiesQuery.scope : "all";
  const browse = useCatalogBrowseState();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = parseSystemsView(searchParams.get(SYSTEMS_PARAM.view));
  const previewId = searchParams.get(SYSTEMS_PARAM.preview);

  // A coverage link from Home (`?coverage=no-owner&scope=...`): the list is
  // narrowed to the systems the gap's own contributor counted, so this list
  // and Home's count are the same set. Never rendered unfiltered while that
  // set is unknown (loading, failed or denied): see `renderCatalog`.
  const triageClient = usePluginClient(TriageApi);
  const coverage = useMemo(
    () => parseCoverageFilter({ params: searchParams }),
    [searchParams],
  );
  const coverageQuery = triageClient.getCoverageGapSystems.useGatedQuery(
    {
      gapId: coverage?.gapId ?? "",
      scope: coverage?.scope,
      environmentId: coverage?.environmentId,
    },
    { enabled: coverage !== undefined, staleTime: 30_000 },
  );
  const coverageIds = coverage ? readyData(coverageQuery)?.systemIds : undefined;
  const removeCoverageFilter = () =>
    setSearchParams((prev) => withoutCoverageFilter({ params: prev }));

  const catalogSystems = data?.systems;
  const systems = useMemo(
    () =>
      catalogSystems && coverageIds
        ? filterSystemsByIds({ systems: catalogSystems, ids: coverageIds })
        : (catalogSystems ?? []),
    [catalogSystems, coverageIds],
  );
  const groups = useMemo(() => data?.groups ?? [], [data]);
  const tagOptions = useMemo(() => collectTagOptions(systems), [systems]);

  // Bulk health from the optional CatalogBrowseHealthSlot filler; `null` until
  // (or unless) a health source reports.
  const [healthStatuses, setHealthStatuses] =
    useState<CatalogHealthStatuses | null>(null);
  const handleStatuses = useCallback((statuses: CatalogHealthStatuses) => {
    setHealthStatuses((prev) =>
      healthStatusesEqual(prev, statuses) ? prev : statuses,
    );
  }, []);
  // The issue verdict (triage): the same status every other surface shows.
  // A system an open major incident or a breaching SLO takes down is down
  // here even when every check passes. One batched read for all systems.
  // Gate-fused: a caller who may not read triage gets health statuses only.
  const globalScope = useGlobalScopeOptional();
  const environmentId = globalScope?.environmentId ?? null;
  const issuesQuery = triageClient.getIssues.useGatedQuery({
    scope: "all",
    environmentId,
    includeAcknowledged: true,
    includeSnoozed: true,
  });
  const issuesData = readyData(issuesQuery);
  const verdicts = useMemo(
    () =>
      issuesData
        ? new Map(
            issuesData.groups.map((group) => [group.systemId, group.status]),
          )
        : undefined,
    [issuesData],
  );
  const statusesWithVerdicts = useMemo(
    () => overlayVerdicts({ statuses: healthStatuses, verdicts }),
    [healthStatuses, verdicts],
  );
  const healthEnabled = statusesWithVerdicts !== null;
  const systemIds = useMemo(() => systems.map((s) => s.id), [systems]);
  const groupIds = useMemo(() => groups.map((g) => g.id), [groups]);
  // Every Follow button on the page (system rows, group headers, the table's
  // group chips) reads its state from ONE request.
  const followRefs = useMemo(
    () => catalogFollowRefs({ systemIds, groupIds }),
    [systemIds, groupIds],
  );
  const state = useMemo(
    () => ({ ...browse.applied, ...browse.view }),
    [browse.applied, browse.view],
  );

  const model = useMemo(
    () =>
      buildBrowseModel({
        systems,
        groups,
        state,
        statuses: statusesWithVerdicts ?? undefined,
      }),
    [systems, groups, state, statusesWithVerdicts],
  );
  const rows = useMemo(() => {
    const filtered = filterManagementLists({
      systems,
      groups,
      state,
      statuses: statusesWithVerdicts ?? undefined,
    });
    return buildSystemsTableRows({
      systems: filtered.systems,
      groups,
      statuses: healthStatuses ?? undefined,
      verdicts,
    });
  }, [systems, groups, state, statusesWithVerdicts, healthStatuses, verdicts]);

  // Every system's own status for the grouped rows, the same value the table
  // shows. Undefined while no health source reported (rows show no status).
  const statusBySystemId = useMemo(() => {
    if (!healthStatuses) return;
    return new Map(
      buildSystemsTableRows({
        systems,
        groups,
        statuses: healthStatuses,
        verdicts,
      }).map((row) => [row.system.id, row.status] as const),
    );
  }, [systems, groups, healthStatuses, verdicts]);

  const setParam = (key: string, value: string | null) =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === null) next.delete(key);
      else next.set(key, value);
      return next;
    });
  const previewSystem = systems.find((system) => system.id === previewId);

  const coverageBar = coverage ? (
    <CoverageFilterBar
      gapId={coverage.gapId}
      matchCount={coverageIds ? systems.length : undefined}
      onRemove={removeCoverageFilter}
    />
  ) : null;

  const renderCoverageUnavailable = () => {
    if (coverageQuery.state === "error") {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          The systems with this gap could not be loaded.{" "}
          <Button
            variant="link"
            size="sm"
            className="h-auto px-0"
            onClick={() => void coverageQuery.refetch()}
          >
            Retry
          </Button>
        </p>
      );
    }
    if (coverageQuery.state === "denied") {
      return (
        <p className="text-sm text-muted-foreground" role="status">
          You cannot see coverage gaps. Remove the filter to browse all systems.
        </p>
      );
    }
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full rounded-md" />
        ))}
      </div>
    );
  };

  const renderCatalog = () => {
    // A coverage filter whose set is not known yet (or could not be read)
    // must not fall through to the unfiltered list: that would present every
    // system as having the gap.
    if (coverage && coverageQuery.state !== "ready") {
      return (
        <div className="space-y-4">
          {coverageBar}
          {renderCoverageUnavailable()}
        </div>
      );
    }
    if (coverage && systems.length === 0) {
      return (
        <div className="space-y-4">
          {coverageBar}
          <ListEmptyState
            resource="systems"
            description="No system you can see has this gap in this scope."
            actions={
              <Button variant="secondary" onClick={removeCoverageFilter}>
                Remove filter
              </Button>
            }
          />
        </div>
      );
    }
    if (model.isEmptyCatalog) {
      return (
        <NoSystemsEmptyState
          scope={entitiesScope}
          actions={
            showCreate ? (
              <Button asChild>
                <Link to={catalogCreateSystemHref()}>
                  <Plus className="size-4" aria-hidden />
                  Add system
                </Link>
              </Button>
            ) : undefined
          }
        />
      );
    }

    const isEmpty =
      view === "table" ? rows.length === 0 : model.isFilteredEmpty;

    return (
      <div className="space-y-4">
        {coverageBar}
        {issuesQuery.state === "error" && (
          <p className="text-sm text-muted-foreground" role="status">
            Open issues could not be loaded, so statuses reflect health checks
            only.
          </p>
        )}
        <CatalogBrowseHealth systemIds={systemIds} onStatuses={handleStatuses} />
        <CatalogBrowseToolbar
          filters={browse.filters.state}
          onFiltersChange={browse.filters.setState}
          onClear={browse.filters.clear}
          groups={groups}
          tagOptions={tagOptions}
          healthEnabled={healthEnabled}
          density={view === "grouped" ? browse.view.density : undefined}
          onDensityChange={view === "grouped" ? browse.setDensity : undefined}
        />
        <div className="flex justify-end">
          <SegmentedControl
            ariaLabel="Systems view"
            size="sm"
            options={VIEW_OPTIONS}
            value={view}
            onValueChange={(value) =>
              setParam(SYSTEMS_PARAM.view, value === "grouped" ? "grouped" : null)
            }
          />
        </div>
        {isEmpty ? (
          <ListEmptyState
            resource="systems"
            description="No systems match the current search and filters."
            actions={
              <Button variant="secondary" onClick={browse.filters.clear}>
                Clear filters
              </Button>
            }
          />
        ) : (
          // Provider plugins wrap the list in their bulk-data providers, so the
          // per-row badges read bulk data instead of fetching one by one.
          <FollowStatesProvider items={followRefs}>
          <CatalogBrowseDataBoundary systemIds={systemIds} groupIds={groupIds}>
            {view === "table" ? (
              <SystemsTable
                rows={rows}
                showStatus={healthEnabled}
                onPreview={(id) => setParam(SYSTEMS_PARAM.preview, id)}
              />
            ) : (
              <div className="space-y-3">
                {model.sections.map((section) => (
                  <CatalogGroupSection
                    key={section.id}
                    section={section}
                    density={model.density}
                    onToggle={browse.setSectionOpen}
                    statusBySystemId={statusBySystemId}
                    filtersActive={hasCatalogFilters(browse.applied)}
                  />
                ))}
              </div>
            )}
          </CatalogBrowseDataBoundary>
          </FollowStatesProvider>
        )}
        <SystemPreviewDrawer
          system={previewSystem}
          onClose={() => setParam(SYSTEMS_PARAM.preview, null)}
        />
      </div>
    );
  };

  return (
    <QueryBoundary
      query={entitiesQuery}
      resource="systems"
      denied={<AccessDenied />}
      loading={
          <div className="space-y-3">
            <Skeleton className="h-9 w-full max-w-md rounded-md" />
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-md" />
            ))}
          </div>
      }
    >
      {renderCatalog}
    </QueryBoundary>
  );
};

/**
 * Systems (`/systems`): every system in one table (or grouped), with a
 * preview drawer. Managers switch to Configure mode (`?configure=1`), which
 * replaced the separate management page: bulk actions, edit, clone, delete
 * and "Add system" (the `/systems/new` page).
 */
const SystemsPageContent: React.FC = () => {
  const { showManage, showCreate } = useCatalogEntryActions();
  const [searchParams, setSearchParams] = useSearchParams();
  const configure = searchParams.get(SYSTEMS_PARAM.configure) === "1";

  const setConfigure = (on: boolean) =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (on) next.set(SYSTEMS_PARAM.configure, "1");
      else next.delete(SYSTEMS_PARAM.configure);
      next.delete(SYSTEMS_PARAM.preview);
      return next;
    });

  const actions = showManage ? (
    <Button
      variant="secondary"
      aria-pressed={configure}
      onClick={() => setConfigure(!configure)}
    >
      {configure ? "Done" : "Configure"}
    </Button>
  ) : undefined;
  // Hidden while the empty catalog's own "Add system" is on screen.
  const createAction = showCreate ? (
    <Button asChild>
      <Link to={catalogCreateSystemHref()}>
        <Plus className="size-4" aria-hidden />
        Add system
      </Link>
    </Button>
  ) : undefined;

  return (
    <PageLayout
      title="Systems"
      subtitle={
        configure
          ? "Configure systems: edit, clone, delete, and assign groups and environments"
          : "Every system, worst first"
      }
      actions={actions}
      createAction={createAction}
    >
      {configure ? (
        <CatalogManagement section="systems" />
      ) : (
        <SystemsBrowse showCreate={showCreate} />
      )}
    </PageLayout>
  );
};

export const SystemsPage = wrapInSuspense(SystemsPageContent);
