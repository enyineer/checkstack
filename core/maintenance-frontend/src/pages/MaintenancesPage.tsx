import { useAllMaintenances } from "../use-all-maintenances";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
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
} from "@checkstack/common";
import {
  Button,
  LoadingSpinner,
  EmptyState,
  DataTable,
  useDataTableFilters,
  parsedFacetValue,
  type DataTableColumn,
  type DataTableFacetOption,
  RowActions,
  RowActionMenu,
  RowAction,
  Checkbox,
  useConfirm,
  PageLayout,
  StatusGlyph,
  resolveSystemLabel,
  QueryBoundary,
  Label,
  useIsMobile,
  Panel,
} from "@checkstack/ui";
import { Plus, Wrench, Trash, Edit2, CheckCircle2 } from "lucide-react";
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

/** Status as glyph + word; only an active window carries the glyph. */
const StatusCell: React.FC<{ status: MaintenanceWithSystems["status"] }> = ({
  status,
}) => (
  <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <StatusGlyph status={maintenanceStatusToKind({ status })} />
    {presentMaintenanceStatus(status).label}
  </span>
);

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
  const isMobile = useIsMobile();
  const systemFilter = readSystemFilter({ searchParams });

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
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));

  // Prune the selection when the selectable set changes so a stale id can
  // never be submitted. Returning the SAME set lets React bail out.
  useEffect(() => {
    setSelectedIds((prev) => {
      const pruned = pruneSelection({ selectedIds: prev, selectableIds });
      return pruned.length === prev.size ? prev : new Set(pruned);
    });
  }, [selectableIds]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(selectableIds));
  };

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
    toast: { ok: "Maintenance deleted", fail: "Failed to delete" },
  });

  const completeMutation = maintenanceClient.closeMaintenance.useMutation({
    toast: { ok: "Maintenance completed", fail: "Failed to complete" },
  });

  const bulkDeleteMutation =
    maintenanceClient.bulkDeleteMaintenances.useMutation({
      toast: { ok: (data) => summarizeBulkOutcome({
            results: data.results,
            successStatus: "deleted",
            successLabel: "deleted",
          }), fail: "Mass delete failed" },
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
          }), fail: "Mass complete failed" },
      onSuccess: () => {
        setSelectedIds(new Set());
      },
    });

  const handleDelete = async (id: string) => {
    const title = maintenances.find((m) => m.id === id)?.title;
    const confirmed = await confirm({
      title: "Delete maintenance",
      description: `Delete ${title ? `"${title}"` : "this maintenance window"}? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const handleComplete = async (id: string) => {
    const title = maintenances.find((m) => m.id === id)?.title;
    const confirmed = await confirm({
      title: "Complete maintenance",
      description: `End ${title ? `"${title}"` : "this maintenance window"} now? Followers get a completed update.`,
      confirmLabel: "Complete",
      variant: "info",
    });
    if (confirmed) completeMutation.mutate({ id });
  };

  const handleBulkDelete = async () => {
    const confirmed = await confirm({
      title: "Delete maintenance windows",
      description: `Delete ${deletableSelected.length} selected ${
        deletableSelected.length === 1 ? "window" : "windows"
      }? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!confirmed) return;
    const ids = deletableSelected.filter((id) => selectableIds.includes(id));
    if (ids.length === 0) return;
    bulkDeleteMutation.mutate({ ids });
  };

  const handleBulkComplete = async () => {
    const confirmed = await confirm({
      title: "Complete maintenance windows",
      description: `Mark ${completableSelected.length} selected ${
        completableSelected.length === 1 ? "window" : "windows"
      } as completed?`,
      confirmLabel: "Complete",
      variant: "info",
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

  const rowActions = (maintenance: MaintenanceWithSystems) =>
    canAccess(maintenance.id) ? (
      <RowActions>
        {canManageMaintenance(maintenance.id) && (
          <RowAction
            icon={Edit2}
            label={`Edit ${maintenance.title}`}
            onClick={() => handleEdit(maintenance)}
          />
        )}
        {/* Only a running window can be ended from the list; a scheduled one
            is edited or deleted instead. */}
        {maintenance.status === "in_progress" && (
          <RowAction
            icon={CheckCircle2}
            label={`Complete ${maintenance.title}`}
            tone="success"
            onClick={() => void handleComplete(maintenance.id)}
          />
        )}
        {canManageMaintenance(maintenance.id) && (
          <RowAction
            icon={Trash}
            label={`Delete ${maintenance.title}`}
            tone="destructive"
            onClick={() => void handleDelete(maintenance.id)}
          />
        )}
      </RowActions>
    ) : null;

  // A phone card spells its one main action out and keeps the rest in the
  // menu, Delete last: as a row of icons, Delete sat right beside Complete.
  const cardActions = (maintenance: MaintenanceWithSystems) => {
    if (!canAccess(maintenance.id)) return null;
    const canManage = canManageMaintenance(maintenance.id);
    return (
      <div className="ml-auto flex items-center gap-1">
        {maintenance.status === "in_progress" && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Complete ${maintenance.title}`}
            onClick={() => void handleComplete(maintenance.id)}
          >
            Complete
          </Button>
        )}
        {canManage && (
          <RowActionMenu
            label={`More actions for ${maintenance.title}`}
            items={[
              { label: "Edit", icon: Edit2, onClick: () => handleEdit(maintenance) },
              {
                label: "Delete",
                icon: Trash,
                tone: "destructive",
                onClick: () => void handleDelete(maintenance.id),
              },
            ]}
          />
        )}
      </div>
    );
  };

  const columns: DataTableColumn<MaintenanceWithSystems>[] = [
    ...(canManageAny
      ? [
          {
            id: "select",
            width: "2rem",
            // Select all lives in the table header, with the row checkboxes.
            header: (
              <Checkbox
                checked={allSelected}
                onCheckedChange={toggleSelectAll}
                aria-label="Select all maintenances"
              />
            ),
            cellClassName: "pr-0",
            cell: (maintenance: MaintenanceWithSystems) =>
              canAccess(maintenance.id) ? (
                <Checkbox
                  checked={selectedIds.has(maintenance.id)}
                  onCheckedChange={() => toggleOne(maintenance.id)}
                  aria-label={`Select maintenance ${maintenance.title}`}
                />
              ) : null,
          },
        ]
      : []),
    {
      id: "status",
      header: "Status",
      sortValue: (maintenance) => maintenanceStatusRank[maintenance.status],
      filterValue: (maintenance) => maintenance.status,
      filterOptions: MAINTENANCE_STATUS_OPTIONS,
      filterAnyLabel: "All statuses",
      cell: (maintenance) => <StatusCell status={maintenance.status} />,
    },
    {
      id: "title",
      header: "Maintenance",
      sortValue: (maintenance) => maintenance.title,
      searchValue: (maintenance) =>
        `${maintenance.title} ${maintenance.description ?? ""}`,
      cell: (maintenance) => (
        <div className="min-w-0">
          <Link
            to={detailHref(maintenance)}
            title={maintenance.title}
            className="font-medium text-foreground hover:underline"
          >
            {maintenance.title}
          </Link>
          {maintenance.description && (
            <p className="max-w-md truncate text-xs text-muted-foreground">
              {maintenance.description}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "systems",
      header: "Systems",
      cellClassName: "text-sm text-muted-foreground",
      searchValue: (maintenance) =>
        summarizeSystemNames({ systemIds: maintenance.systemIds, systems }),
      cell: (maintenance) =>
        summarizeSystemNames({ systemIds: maintenance.systemIds, systems }),
    },
    {
      id: "window",
      header: "Window",
      sortValue: (maintenance) => new Date(maintenance.startAt).getTime(),
      cellClassName: "numeric whitespace-nowrap text-sm",
      cell: (maintenance) => (
        <div>
          <div>{formatWindowRange(maintenance)}</div>
          <div className="text-xs text-muted-foreground">
            {formatWindowDuration(windowLengthMs(maintenance))}
          </div>
        </div>
      ),
    },
    {
      id: "actions",
      header: "",
      width: canManageAny ? "10rem" : "3rem",
      cell: (maintenance: MaintenanceWithSystems) => (
        <div className="flex items-center justify-end gap-1">
          {followButton(maintenance)}
          {rowActions(maintenance)}
        </div>
      ),
    },
  ];

  return (
    <PageLayout
      title="Maintenance"
      subtitle="Planned windows when systems are expected to be down or degraded"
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
            onClick={() => {
              setSearchParams(withoutSystemFilter({ searchParams }), {
                replace: true,
              });
            }}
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
          {/* The bulk bar only exists while something is selected; a phone
              has no table header, so it also carries "Select all". */}
          {canManageAny && (selectedIds.size > 0 || isMobile) && (
            <Panel padding="sm" className="mb-3 flex flex-wrap items-center justify-between gap-3 px-4">
              <Label className="font-normal leading-normal flex items-center gap-2 text-sm">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={toggleSelectAll}
                  aria-label="Select all maintenances"
                />
                <span className="text-muted-foreground">
                  {selectedIds.size > 0
                    ? `${selectedIds.size} selected`
                    : "Select all"}
                </span>
              </Label>
              {selectedIds.size > 0 && (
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
                    <Trash className="mr-2 h-4 w-4" />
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
              )}
            </Panel>
          )}

          <FollowStatesProvider items={followItems}>
            <DataTable
              data={maintenances}
              columns={columns}
              getRowId={(maintenance) => maintenance.id}
              filters={filters.state}
              onFiltersChange={filters.setState}
              onClearFilters={filters.clear}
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
              searchPlaceholder="Search maintenance..."
              getRowProps={(maintenance) => ({
                selected: selectedIds.has(maintenance.id),
                className: "hover:bg-surface-inset",
              })}
              // The list arrives already narrowed by the server, so an empty
              // `data` means either "none exist" or "none match". Suppressing
              // `emptyState` while a filter is active tells them apart.
              emptyState={
                filters.active || systemFilter ? undefined : (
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
                )
              }
              noResultsState={
                <EmptyState
                  icon={<Wrench className="size-10" />}
                  title="No maintenance matches your filters"
                  description="Completed windows are hidden unless you ask for them."
                  actions={
                    <Button variant="secondary" onClick={filters.clear}>
                      Clear filters
                    </Button>
                  }
                />
              }
              renderMobileCard={(maintenance) => (
                <Panel
                  data-state={
                    selectedIds.has(maintenance.id) ? "selected" : undefined
                  }
                  className="data-[state=selected]:border-primary"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {canAccess(maintenance.id) && (
                        <Checkbox
                          checked={selectedIds.has(maintenance.id)}
                          onCheckedChange={() => toggleOne(maintenance.id)}
                          aria-label={`Select maintenance ${maintenance.title}`}
                        />
                      )}
                      <Link
                        to={detailHref(maintenance)}
                        className="min-w-0 truncate font-medium text-foreground hover:underline"
                      >
                        {maintenance.title}
                      </Link>
                    </div>
                    <span className="shrink-0 text-sm">
                      <StatusCell status={maintenance.status} />
                    </span>
                  </div>
                  <p className="numeric mt-2 text-sm">
                    {formatWindowRange(maintenance)}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {formatWindowDuration(windowLengthMs(maintenance))}
                    </span>
                  </p>
                  {maintenance.systemIds.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {summarizeSystemNames({
                        systemIds: maintenance.systemIds,
                        systems,
                      })}
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-1">
                    {followButton(maintenance)}
                    {cardActions(maintenance)}
                  </div>
                </Panel>
              )}
            />
          </FollowStatesProvider>
        </>
        )}
      </QueryBoundary>
    </PageLayout>
  );
};

export const MaintenancesPage = wrapInSuspense(MaintenancesPageContent);
