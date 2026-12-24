import { useAllMaintenances } from "../use-all-maintenances";
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
  readyData,
} from "@checkstack/frontend-api";
import { MaintenanceApi } from "../api";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  maintenanceAccess,
  maintenanceResourceTypes,
  maintenanceRoutes,
  maintenanceStatusToKind,
  MaintenanceStatusEnum,
  pluginMetadata as maintenancePluginMetadata,
  maintenanceAlertType,
  maintenanceFollowSubject,
  maintenanceTarget,
} from "@checkstack/maintenance-common";
import {
  FollowButton,
  FollowStatesProvider,
} from "@checkstack/notification-frontend";
import { Tip } from "@checkstack/tips-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  readSystemFilter,
  resolveRoute,
  withoutSystemFilter,
  countLabel,
  doneText,
} from "@checkstack/common";
import {
  Button,
  LoadingSpinner,
  EmptyState,
  DataTable,
  useDataTableFilters,
  parsedFacetValue,
  type ListColumns,
  type DataTableFacetOption,
  ActionIcon,
  Checkbox,
  useConfirm,
  PageLayout,
  resolveSystemLabel,
  QueryBoundary,
  Label,
  Panel,
} from "@checkstack/ui";
import { CheckCircle2, Plus, Wrench } from "lucide-react";
import {
  maintenanceStatusRank,
  presentMaintenanceStatus,
} from "../utils/badges";
import { formatWindowDuration, windowLengthMs } from "../utils/duration";
import {
  summarizeSystemNames,
  selectableMaintenanceIds,
  completableMaintenanceIds,
  pruneSelection,
  summarizeBulkOutcome,
} from "./maintenanceConfig.logic";
import {
  filterBySystem,
  formatWindowRange,
} from "./maintenancesIndex.logic";
import { maintenanceContract } from "@checkstack/maintenance-common";
import { scheduleMaintenancePath } from "../system-hub.logic";

/**
 * Lifecycle status facet. Labels come from the same presenter the detail page
 * uses. URL-backed, so `?status=in_progress` links work.
 */
const MAINTENANCE_STATUS_FACET_ID = "status";
const MAINTENANCE_STATUS_OPTIONS: readonly DataTableFacetOption[] =
  MaintenanceStatusEnum.options.map((status) => ({
    value: status,
    label: presentMaintenanceStatus(status).label,
  }));

/**
 * The Maintenance index (Incidents > Maintenance). One page for everyone: the
 * list is read-gated (anonymous visitors hold `maintenance.read` by default)
 * and post-filtered by the caller's grants on the backend. Management is
 * layered on per capability:
 *
 * - "Schedule maintenance" shows when the caller may create a window
 *   (`useProcedureAccess` on `createMaintenance`, which includes a
 *   team-scoped system manager).
 * - Row actions and multi-select show per window the caller may manage
 *   (`useResourceAccess`).
 *
 * `/maintenance/config` (the former management page) redirects here.
 */
const MaintenancesPageContent: React.FC = () => {
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    MaintenanceApi.contract.createMaintenance,
  );

  const filters = useDataTableFilters({
    facetIds: [MAINTENANCE_STATUS_FACET_ID],
  });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: MAINTENANCE_STATUS_FACET_ID,
    schema: MaintenanceStatusEnum,
  });
  // Completed windows are hidden by default; this WIDENS the list, so it is
  // not a facet.
  // Kept in the URL (`?completed=1`) so the view can be shared and survives a
  // reload, like the facets.
  const showCompleted = searchParams.get("completed") === "1";
  const setShowCompleted = (next: boolean) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next) params.set("completed", "1");
        else params.delete("completed");
        return params;
      },
      { replace: true },
    );
  const systemFilter = readSystemFilter({ searchParams });
  const showAllSystems = () =>
    setSearchParams(withoutSystemFilter({ searchParams }), { replace: true });

  const confirm = useConfirm();

  // Multi-select for the mass actions; only manageable ids ever enter it.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // The list is paginated server-side; the index searches, sorts and selects
  // over the whole set, so it reads every page (no rows are left out).
  const maintenancesQuery = useAllMaintenances({
    filters:
      statusFilter === undefined
        ? { includeCompleted: showCompleted }
        : { status: statusFilter, includeCompleted: showCompleted },
  });
  // Rows for the selection / access hooks; the list itself renders through
  // the QueryBoundary below (error and denied never reach the empty state).
  const maintenancesData = readyData(maintenancesQuery);
  const listScope =
    maintenancesQuery.state === "ready" ? maintenancesQuery.scope : "all";

  // Only labels systems (falls back to the raw id), never an empty state.
  // false-all-clear-safe: this read only turns system ids into names (a
  // failed or denied read falls back to the raw id); no empty state on the
  // page is computed from it.
  const systemsRead = catalogClient.listSystems.useGatedQuery({});

  const maintenances = useMemo(
    () =>
      filterBySystem({
        items: maintenancesData?.items ?? [],
        systemId: systemFilter,
      }),
    [maintenancesData, systemFilter],
  );
  const systems = readyData(systemsRead)?.systems ?? [];

  const maintenanceIds = useMemo(
    () => maintenances.map((m) => m.id),
    [maintenances],
  );
  // Respond (operate) covers completing; Manage covers edit and delete.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: maintenanceAccess.maintenance.operate,
    objectType: maintenanceResourceTypes.maintenance,
    resourceIds: maintenanceIds,
  });
  const { canAccess: canManageMaintenance } = accessApi.useResourceAccess({
    accessRule: maintenanceAccess.maintenance.manage,
    objectType: maintenanceResourceTypes.maintenance,
    resourceIds: maintenanceIds,
  });

  const selectableIds = useMemo(
    () => selectableMaintenanceIds({ maintenances, canAccess }),
    [maintenances, canAccess],
  );
  const canManageAny = selectableIds.length > 0;
  const completableSelected = completableMaintenanceIds({
    selectedIds,
    maintenances,
    canAccess,
  });
  // Bulk delete needs MANAGE; the rest of the selection (respond only) is skipped.
  const deletableSelected = [...selectedIds].filter((id) =>
    canManageMaintenance(id),
  );

  // Prune the selection when the selectable set changes so a stale id can
  // never be submitted. Returning the SAME set lets React bail out.
  useEffect(() => {
    setSelectedIds((prev) => {
      const pruned = pruneSelection({ selectedIds: prev, selectableIds });
      return pruned.length === prev.size ? prev : new Set(pruned);
    });
  }, [selectableIds]);

  // The editor is its own page: `?action=create` (the command palette, old
  // links), optionally carrying ?system= (or the legacy ?systemId=), forwards
  // to it with the system pre-selected.
  useEffect(() => {
    if (searchParams.get("action") !== "create") return;
    void navigate(
      scheduleMaintenancePath({ systemId: readSystemFilter({ searchParams }) }),
      { replace: true },
    );
  }, [searchParams, navigate]);

  const deleteMutation = maintenanceClient.deleteMaintenance.useMutation({
    toast: { ok: doneText({ thing: "Maintenance", done: "deleted" }), fail: "Could not delete" },
  });

  const completeMutation = maintenanceClient.closeMaintenance.useMutation({
    toast: { ok: doneText({ thing: "Maintenance", done: "completed" }), fail: "Could not complete" },
  });

  const bulkDeleteMutation =
    maintenanceClient.bulkDeleteMaintenances.useMutation({
      toast: { ok: (data) => summarizeBulkOutcome({
            results: data.results,
            successStatus: "deleted",
            successLabel: "deleted",
          }), fail: "Could not delete the maintenances" },
      onSuccess: () => {
        setSelectedIds(new Set());
      },
    });

  const bulkCompleteMutation =
    maintenanceClient.bulkCloseMaintenances.useMutation({
      toast: { ok: (data) => summarizeBulkOutcome({
            results: data.results,
            successStatus: "completed",
            successLabel: "completed",
          }), fail: "Could not complete the maintenances" },
      onSuccess: () => {
        setSelectedIds(new Set());
      },
    });

  const handleDelete = async (id: string) => {
    const title = maintenances.find((m) => m.id === id)?.title;
    const confirmed = await confirm.confirmDelete({
      type: "maintenance window",
      name: title ?? "this maintenance window",
      loses: "Its updates are deleted too.",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const handleComplete = async (id: string) => {
    const title = maintenances.find((m) => m.id === id)?.title;
    const confirmed = await confirm.confirmAction({
      action: "complete",
      type: "maintenance window",
      name: title ?? "this maintenance window",
      effect: "It ends now. Followers get a completed update.",
    });
    if (confirmed) completeMutation.mutate({ id });
  };

  const handleBulkDelete = async () => {
    const count = deletableSelected.length;
    const confirmed = await confirm.confirmDelete({
      type: count === 1 ? "maintenance window" : "maintenance windows",
      name: countLabel({ count, singular: "maintenance window" }),
      loses: count === 1 ? "Its updates are deleted too." : "Their updates are deleted too.",
    });
    if (!confirmed) return;
    const ids = deletableSelected.filter((id) => selectableIds.includes(id));
    if (ids.length === 0) return;
    bulkDeleteMutation.mutate({ ids });
  };

  const handleBulkComplete = async () => {
    const count = completableSelected.length;
    const confirmed = await confirm.confirmAction({
      action: "complete",
      type: count === 1 ? "maintenance window" : "maintenance windows",
      name: countLabel({ count, singular: "maintenance window" }),
      effect: count === 1 ? "It ends now." : "They end now.",
    });
    if (!confirmed) return;
    if (completableSelected.length === 0) return;
    bulkCompleteMutation.mutate({ ids: completableSelected });
  };

  // A list narrowed to one system schedules for that system.
  const handleCreate = () => {
    void navigate(scheduleMaintenancePath({ systemId: systemFilter }));
  };

  const handleEdit = (maintenance: MaintenanceWithSystems) => {
    void navigate(
      resolveRoute(maintenanceRoutes.routes.edit, {
        maintenanceId: maintenance.id,
      }),
    );
  };

  const detailHref = (maintenance: MaintenanceWithSystems) =>
    resolveRoute(maintenanceRoutes.routes.detail, {
      maintenanceId: maintenance.id,
    });

  // One getFollowStates request for every row's Follow button.
  const followItems = useMemo(
    () =>
      maintenances.map((maintenance) =>
        maintenanceFollowSubject({
          maintenanceId: maintenance.id,
          systemIds: maintenance.systemIds,
        }),
      ),
    [maintenances],
  );

  const followButton = (maintenance: MaintenanceWithSystems) => (
    <FollowButton
      target={maintenanceTarget}
      resourceKey={maintenance.id}
      label={maintenance.title}
      parents={
        maintenanceFollowSubject({
          maintenanceId: maintenance.id,
          systemIds: maintenance.systemIds,
        }).parents
      }
      compact
    />
  );

  const columns: ListColumns<MaintenanceWithSystems> = {
    status: {
      id: "status",
      value: (maintenance) => ({
        status: maintenanceStatusToKind({ status: maintenance.status }),
        word: presentMaintenanceStatus(maintenance.status).label,
      }),
      sortValue: (maintenance) => maintenanceStatusRank[maintenance.status],
      filterValue: (maintenance) => maintenance.status,
      filterOptions: MAINTENANCE_STATUS_OPTIONS,
      width: "9rem",
    },
    name: {
      id: "title",
      text: (maintenance) => maintenance.title,
      searchValue: (maintenance) => maintenance.description,
      to: detailHref,
      description: (maintenance) => maintenance.description,
    },
    facts: [
      {
        id: "systems",
        header: "Systems",
        priority: "medium",
        card: true,
        width: "14rem",
        // The description is searchable too.
        searchValue: (maintenance) =>
          summarizeSystemNames({ systemIds: maintenance.systemIds, systems }),
        cell: (maintenance) => (
          <span className="text-muted-foreground">
            {summarizeSystemNames({ systemIds: maintenance.systemIds, systems })}
          </span>
        ),
      },
      {
        id: "window",
        header: "Window",
        priority: "high",
        card: true,
        width: "14rem",
        sortValue: (maintenance) => new Date(maintenance.startAt).getTime(),
        cell: (maintenance) => (
          <div className="numeric whitespace-nowrap">
            <div>{formatWindowRange(maintenance)}</div>
            <div className="text-xs text-muted-foreground">
              {formatWindowDuration(windowLengthMs(maintenance))}
            </div>
          </div>
        ),
      },
    ],
    actions: (maintenance) => {
      const controls = followButton(maintenance);
      if (!canAccess(maintenance.id)) return { controls };
      const edit = canManageMaintenance(maintenance.id)
        ? ({ kind: "edit", onClick: () => handleEdit(maintenance) } as const)
        : undefined;
      // Only a running window can be ended from the list; a scheduled one is
      // edited or deleted instead.
      const complete =
        maintenance.status === "in_progress"
          ? ({
              label: "Complete",
              icon: CheckCircle2,
              tone: "success",
              onClick: () => void handleComplete(maintenance.id),
            } as const)
          : undefined;
      const remove = canManageMaintenance(maintenance.id)
        ? ({ kind: "delete", onClick: () => void handleDelete(maintenance.id) } as const)
        : undefined;
      return {
        controls,
        primary: complete ?? edit,
        more: [complete ? edit : undefined, remove].filter(
          (action) => action !== undefined,
        ),
      };
    },
  };

  return (
    <PageLayout
      title="Maintenance"
      subtitle="Planned windows when systems are expected to be down or degraded."
      actions={<FollowButton everything alertType={maintenanceAlertType} />}
      createAction={
        canCreate ? (
          <Tip
            plugin={maintenancePluginMetadata}
            id="windows.create"
            gate={{ procedure: maintenanceContract.createMaintenance }}
            title="Tell Checkstack about expected downtime"
            description="A maintenance window marks a period where you expect a system to be partly or fully unavailable. Checkstack shows the system as under maintenance on the status page, holds back notifications and can exclude the window from SLO error budgets."
            side="bottom"
            align="end"
          >
            <Button onClick={handleCreate}>
              <Plus className="mr-2 h-4 w-4" />
              Schedule maintenance
            </Button>
          </Tip>
        ) : undefined
      }
    >
      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-medium">
            {resolveSystemLabel({ systems, systemId: systemFilter })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={showAllSystems}
          >
            Show all systems
          </Button>
        </div>
      )}

      <QueryBoundary
        query={maintenancesQuery}
        resource="maintenance windows"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
        <>
          {/* The bulk bar only exists while something is selected; the table
              brings the checkboxes and "Select all". */}
          {canManageAny && selectedIds.size > 0 && (
            <Panel padding="sm" className="mb-3 flex flex-wrap items-center justify-between gap-3 px-4">
              <span className="text-sm text-muted-foreground">
                {selectedIds.size} selected
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleBulkComplete()}
                  disabled={completableSelected.length === 0}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Complete
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void handleBulkDelete()}
                  disabled={deletableSelected.length === 0}
                >
                  <ActionIcon kind="delete" className="mr-2 h-4 w-4" />
                  Delete
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedIds(new Set())}
                >
                  Clear
                </Button>
              </div>
            </Panel>
          )}

          <FollowStatesProvider items={followItems}>
            <DataTable
              noun={{ singular: "maintenance window", plural: "maintenance windows" }}
              data={maintenances}
              columns={columns}
              getRowId={(maintenance) => maintenance.id}
              filters={filters.state}
              onFiltersChange={filters.setState}
              onClearFilters={filters.active ? filters.clear : showAllSystems}
              filterExtras={
                <Label className="font-normal leading-normal flex items-center gap-2 whitespace-nowrap text-sm">
                  <Checkbox
                    checked={showCompleted}
                    onCheckedChange={(checked) =>
                      setShowCompleted(checked === true)
                    }
                  />
                  Show completed
                </Label>
              }
              selection={
                canManageAny
                  ? {
                      selected: selectedIds,
                      onSelectedChange: setSelectedIds,
                      canSelect: (maintenance) => canAccess(maintenance.id),
                    }
                  : undefined
              }
              // The system filter sits above the table, which cannot see it.
              narrowed={systemFilter !== undefined}
              noResultsHint={showCompleted ? undefined : "Completed windows are hidden."}
              emptyState={
                <EmptyState
                  icon={<Wrench className="size-10" />}
                  title={
                    listScope === "visible"
                      ? "No planned maintenance you can see"
                      : "No planned maintenance"
                  }
                  description={
                    canCreate
                      ? "A maintenance window marks a system as expected to be down or degraded for a set period. Checks keep running, the status page shows it as under maintenance, and its alerts are held back."
                      : listScope === "visible"
                        ? "No maintenance you can see is planned right now."
                        : "No maintenance is planned right now."
                  }
                  ownsCreateAction
                  actions={
                    canCreate ? (
                      <Button onClick={handleCreate}>
                        <Plus className="mr-2 h-4 w-4" />
                        Schedule maintenance
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
          </FollowStatesProvider>
        </>
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const MaintenancesPage = wrapInSuspense(MaintenancesPageContent);
