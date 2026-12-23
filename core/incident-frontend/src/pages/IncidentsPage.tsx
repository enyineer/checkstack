import { useAllIncidents } from "../use-all-incidents";
import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  useQueryClient,
  wrapInSuspense,
  readyData,
} from "@checkstack/frontend-api";
import { IncidentApi } from "../api";
import type { IncidentWithSystems } from "@checkstack/incident-common";
import {
  incidentAccess,
  incidentResourceTypes,
  incidentRoutes,
  incidentSeverityToKind,
  IncidentSeverityEnum,
  IncidentStatusEnum,
  pluginMetadata as incidentPluginMetadata,
  incidentAlertType,
  incidentFollowSubject,
  incidentTarget,
} from "@checkstack/incident-common";
import {
  FollowButton,
  FollowStatesProvider,
} from "@checkstack/notification-frontend";
import { Tip, TipBanner } from "@checkstack/tips-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  APP_DOC_SLUGS,
  docsPath,
  readSystemFilter,
  withoutSystemFilter,
  resolveRoute,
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
  DateTimeText,
  Panel,
} from "@checkstack/ui";
import {
  Plus,
  AlertTriangle,
  Trash,
  Edit2,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { incidentCreateHref } from "./incidentEditor.logic";
import {
  incidentSeverityRank,
  presentIncidentSeverity,
  incidentStatusRank,
  presentIncidentStatus,
} from "../utils/badges";
import {
  canResolveIncident,
  selectableIncidentIds,
  resolvableIncidentIds,
  pruneSelection,
  summarizeBulkOutcome,
} from "./incidentConfig.logic";
import {
  filterBySystem,
  incidentDisplayId,
} from "./incidentsIndex.logic";
import { incidentContract } from "@checkstack/incident-common";

/**
 * In-app deep-link to the Incidents concept page (same-origin Starlight build
 * served at `/checkstack/*`). Slug is centralised in `APP_DOC_SLUGS` and guarded
 * against renames by `docs-links.test.ts`.
 */
const DOCS_INCIDENTS = docsPath(APP_DOC_SLUGS.incidents);

/** Inline "Learn more" link to the incidents concept docs. */
const IncidentLearnMore = () => (
  <a
    href={DOCS_INCIDENTS}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:no-underline"
  >
    Learn more
    <ExternalLink className="h-3 w-3" />
  </a>
);

/**
 * Status and severity facets. Labels come from the same presenters the detail
 * page uses; declaring them keeps the lifecycle and impact order, which
 * deriving from the data would sort alphabetically.
 *
 * The status selection ALSO narrows the list query (that is what reduces the
 * fetch); the column filter re-applying it over already-scoped rows is a
 * harmless no-op that keeps the control attached to the column it filters.
 * The facet is URL-backed, so `?status=investigating` links work.
 */
const INCIDENT_STATUS_FACET_ID = "status";
const INCIDENT_SEVERITY_FACET_ID = "severity";

const INCIDENT_SEVERITY_OPTIONS: readonly DataTableFacetOption[] =
  IncidentSeverityEnum.options
    .toSorted((a, b) => incidentSeverityRank[a] - incidentSeverityRank[b])
    .map((severity) => ({
      value: severity,
      label: presentIncidentSeverity(severity).label,
    }));
const INCIDENT_STATUS_OPTIONS: readonly DataTableFacetOption[] =
  IncidentStatusEnum.options.map((status) => ({
    value: status,
    label: presentIncidentStatus(status).label,
  }));

/** Severity as glyph + word: the one coloured dimension of an incident row. */
const SeverityCell: React.FC<{
  severity: IncidentWithSystems["severity"];
}> = ({ severity }) => (
  <span className="inline-flex items-center gap-2 whitespace-nowrap">
    <StatusGlyph status={incidentSeverityToKind({ severity })} />
    {presentIncidentSeverity(severity).label}
  </span>
);

/**
 * The Incidents index (Incidents > Incidents). One page for everyone: the
 * list is read-gated (anonymous visitors hold `incident.read` by default) and
 * its rows are post-filtered by the caller's grants on the backend. The
 * management controls are layered on per capability:
 *
 * - "Report incident" shows when the caller may create one
 *   (`useProcedureAccess` on `createIncident`, which includes a team-scoped
 *   system manager).
 * - Row actions and multi-select show per incident the caller may manage
 *   (`useResourceAccess`), so a team-scoped manager sees them only on theirs.
 *
 * `/incidents/config` (the former management page) redirects here.
 */
const IncidentsPageContent: React.FC = () => {
  const incidentClient = usePluginClient(IncidentApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  // Deleting or resolving incidents can lift a health override they forced,
  // which is healthcheck's derived data (a different plugin) - invalidate it
  // explicitly (Pillar 2 of the query-invalidation rule).
  const invalidateSystemHealth = () => {
    void queryClient.invalidateQueries({ queryKey: [["healthcheck"]] });
  };

  // Create capability, derived from the create procedure's contract.
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    IncidentApi.contract.createIncident,
  );

  const filters = useDataTableFilters({
    facetIds: [INCIDENT_STATUS_FACET_ID, INCIDENT_SEVERITY_FACET_ID],
  });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: INCIDENT_STATUS_FACET_ID,
    schema: IncidentStatusEnum,
  });
  // NOT a facet: a facet NARROWS, and this WIDENS the list to include resolved
  // incidents.
  // Kept in the URL (`?resolved=1`) so the view can be shared and survives a
  // reload, like the facets.
  const showResolved = searchParams.get("resolved") === "1";
  const setShowResolved = (next: boolean) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next) params.set("resolved", "1");
        else params.delete("resolved");
        return params;
      },
      { replace: true },
    );
  const isMobile = useIsMobile();
  const systemFilter = readSystemFilter({ searchParams });

  const confirm = useConfirm();

  // Multi-select for the mass actions. Only ids the user can MANAGE ever
  // enter this set (see selectableIds + toggle handlers below).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // The list is paginated server-side; the index searches, sorts and selects
  // over the whole set, so it reads every page (no rows are left out).
  const incidentsQuery = useAllIncidents({
    filters:
      statusFilter === undefined
        ? { includeResolved: showResolved }
        : { status: statusFilter, includeResolved: showResolved },
  });
  // Rows for the selection / access hooks; the list itself renders through
  // the QueryBoundary below (error and denied never reach the empty state).
  const incidentsData = readyData(incidentsQuery);
  const listScope = incidentsQuery.state === "ready" ? incidentsQuery.scope : "all";

  // Only labels systems (falls back to the raw id), never an empty state.
  // false-all-clear-safe: this read only turns system ids into names (a
  // failed or denied read falls back to the raw id); no empty state on the
  // page is computed from it.
  const systemsRead = catalogClient.listSystems.useGatedQuery({});

  const incidents = useMemo(
    () =>
      filterBySystem({
        items: incidentsData?.items ?? [],
        systemId: systemFilter,
      }),
    [incidentsData, systemFilter],
  );
  const systems = readyData(systemsRead)?.systems ?? [];

  // Per-resource action gates: the global rule OR a team grant on the incident.
  // Respond (operate) covers resolving; Manage covers edit and delete.
  const incidentIds = useMemo(() => incidents.map((i) => i.id), [incidents]);
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: incidentAccess.incident.operate,
    objectType: incidentResourceTypes.incident,
    resourceIds: incidentIds,
  });
  const { canAccess: canManageIncident } = accessApi.useResourceAccess({
    accessRule: incidentAccess.incident.manage,
    objectType: incidentResourceTypes.incident,
    resourceIds: incidentIds,
  });

  const selectableIds = useMemo(
    () => selectableIncidentIds({ incidents, canAccess }),
    [incidents, canAccess],
  );
  const canManageAny = selectableIds.length > 0;
  const resolvableSelected = resolvableIncidentIds({
    selectedIds,
    incidents,
    canAccess,
  });
  // Bulk delete needs MANAGE; the rest of the selection (respond only) is skipped.
  const deletableSelected = [...selectedIds].filter((id) =>
    canManageIncident(id),
  );
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));

  // Prune the selection whenever the selectable set changes (refetch, grant
  // revoked, row deleted) so a stale id can never be submitted. Returning the
  // SAME set when nothing changed lets React bail out of the re-render.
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

  // Legacy `?action=create` links (old bookmarks, `/incidents/config`),
  // optionally carrying ?system= (or ?systemId=): forward to the full-page
  // editor with that system pre-selected.
  useEffect(() => {
    if (searchParams.get("action") === "create" && canCreate) {
      const systemId = readSystemFilter({ searchParams });
      void navigate(incidentCreateHref({ systemIds: systemId ? [systemId] : [] }), {
        replace: true,
      });
    }
  }, [searchParams, canCreate, navigate]);

  const deleteMutation = incidentClient.deleteIncident.useMutation({
    toast: { ok: "Incident deleted", fail: "Failed to delete" },
    onSuccess: () => {
      invalidateSystemHealth();
    },
  });

  const resolveMutation = incidentClient.resolveIncident.useMutation({
    toast: { ok: "Incident resolved", fail: "Failed to resolve" },
    onSuccess: () => {
      invalidateSystemHealth();
    },
  });

  const bulkDeleteMutation = incidentClient.bulkDeleteIncidents.useMutation({
    toast: { ok: (data) => summarizeBulkOutcome({
          results: data.results,
          successStatus: "deleted",
          successLabel: "deleted",
        }), fail: "Mass delete failed" },
    onSuccess: () => {
      invalidateSystemHealth();
      setSelectedIds(new Set());
    },
  });

  const bulkResolveMutation = incidentClient.bulkResolveIncidents.useMutation({
    toast: { ok: (data) => summarizeBulkOutcome({
          results: data.results,
          successStatus: "resolved",
          successLabel: "resolved",
        }), fail: "Mass resolve failed" },
    onSuccess: () => {
      invalidateSystemHealth();
      setSelectedIds(new Set());
    },
  });

  const handleDelete = async (id: string) => {
    const title = incidents.find((incident) => incident.id === id)?.title;
    const confirmed = await confirm({
      title: "Delete incident",
      description: `Delete ${title ? `"${title}"` : "this incident"}? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const handleResolve = async (id: string) => {
    const title = incidents.find((incident) => incident.id === id)?.title;
    const confirmed = await confirm({
      title: "Resolve incident",
      description: `Resolve ${title ? `"${title}"` : "this incident"}? Followers get a resolved update.`,
      confirmLabel: "Resolve",
      variant: "info",
    });
    if (confirmed) resolveMutation.mutate({ id });
  };

  const handleBulkDelete = async () => {
    const confirmed = await confirm({
      title: "Delete incidents",
      description: `Delete ${deletableSelected.length} selected ${
        deletableSelected.length === 1 ? "incident" : "incidents"
      }? This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!confirmed) return;
    const ids = deletableSelected.filter((id) => selectableIds.includes(id));
    if (ids.length === 0) return;
    bulkDeleteMutation.mutate({ ids });
  };

  const handleBulkResolve = async () => {
    const confirmed = await confirm({
      title: "Resolve incidents",
      description: `Mark ${resolvableSelected.length} selected ${
        resolvableSelected.length === 1 ? "incident" : "incidents"
      } as resolved?`,
      confirmLabel: "Resolve",
      variant: "info",
    });
    if (!confirmed) return;
    if (resolvableSelected.length === 0) return;
    bulkResolveMutation.mutate({ ids: resolvableSelected });
  };

  // A list narrowed to one system reports an incident for that system.
  const handleCreate = () => {
    void navigate(incidentCreateHref({ systemIds: systemFilter ? [systemFilter] : [] }));
  };

  const handleEdit = (incident: IncidentWithSystems) => {
    void navigate(resolveRoute(incidentRoutes.routes.edit, { incidentId: incident.id }));
  };

  const getSystemNames = (systemIds: string[]): string => {
    const names = systemIds
      .map((id) => resolveSystemLabel({ systems, systemId: id }))
      .slice(0, 3);
    if (systemIds.length > 3) {
      names.push(`+${systemIds.length - 3} more`);
    }
    return names.join(", ");
  };

  const detailHref = (incident: IncidentWithSystems) =>
    resolveRoute(incidentRoutes.routes.detail, { incidentId: incident.id });

  // One getFollowStates request for every row's Follow button.
  const followItems = useMemo(
    () =>
      incidents.map((incident) =>
        incidentFollowSubject({
          incidentId: incident.id,
          systemIds: incident.systemIds,
        }),
      ),
    [incidents],
  );

  const followButton = (incident: IncidentWithSystems) => (
    <FollowButton
      target={incidentTarget}
      resourceKey={incident.id}
      label={incident.title}
      parents={
        incidentFollowSubject({
          incidentId: incident.id,
          systemIds: incident.systemIds,
        }).parents
      }
      compact
    />
  );

  const rowActions = (incident: IncidentWithSystems) =>
    canAccess(incident.id) ? (
      <RowActions>
        {canManageIncident(incident.id) && (
          <RowAction
            icon={Edit2}
            label={`Edit ${incident.title}`}
            onClick={() => handleEdit(incident)}
          />
        )}
        {canResolveIncident({ status: incident.status }) && (
          <RowAction
            icon={CheckCircle2}
            label={`Resolve ${incident.title}`}
            tone="success"
            onClick={() => void handleResolve(incident.id)}
          />
        )}
        {canManageIncident(incident.id) && (
          <RowAction
            icon={Trash}
            label={`Delete ${incident.title}`}
            tone="destructive"
            onClick={() => void handleDelete(incident.id)}
          />
        )}
      </RowActions>
    ) : null;

  // A phone card spells its one main action out and keeps the rest in the
  // menu, Delete last: as a row of icons, Delete sat right beside Resolve.
  const cardActions = (incident: IncidentWithSystems) => {
    if (!canAccess(incident.id)) return null;
    const canManage = canManageIncident(incident.id);
    return (
      <div className="ml-auto flex items-center gap-1">
        {canResolveIncident({ status: incident.status }) && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Resolve ${incident.title}`}
            onClick={() => void handleResolve(incident.id)}
          >
            Resolve
          </Button>
        )}
        {canManage && (
          <RowActionMenu
            label={`More actions for ${incident.title}`}
            items={[
              { label: "Edit", icon: Edit2, onClick: () => handleEdit(incident) },
              {
                label: "Delete",
                icon: Trash,
                tone: "destructive",
                onClick: () => void handleDelete(incident.id),
              },
            ]}
          />
        )}
      </div>
    );
  };

  const columns: DataTableColumn<IncidentWithSystems>[] = [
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
                aria-label="Select all incidents"
              />
            ),
            cellClassName: "pr-0",
            cell: (incident: IncidentWithSystems) =>
              canAccess(incident.id) ? (
                <Checkbox
                  checked={selectedIds.has(incident.id)}
                  onCheckedChange={() => toggleOne(incident.id)}
                  aria-label={`Select incident ${incident.title}`}
                />
              ) : null,
          },
        ]
      : []),
    {
      id: "severity",
      header: "Severity",
      sortValue: (incident) => incidentSeverityRank[incident.severity],
      filterValue: (incident) => incident.severity,
      filterOptions: INCIDENT_SEVERITY_OPTIONS,
      filterAnyLabel: "All severities",
      cell: (incident) => <SeverityCell severity={incident.severity} />,
    },
    {
      id: "title",
      header: "Incident",
      sortValue: (incident) => incident.title,
      searchValue: (incident) =>
        `${incidentDisplayId({ incident }) ?? ""} ${incident.title} ${
          incident.description ?? ""
        }`,
      cell: (incident) => {
        const incidentRef = incidentDisplayId({ incident });
        return (
          <div className="min-w-0">
            <Link
              to={detailHref(incident)}
              title={incident.title}
              className="font-medium text-foreground hover:underline"
            >
              {incidentRef && (
                <span className="mr-2 font-mono text-muted-foreground">
                  {incidentRef}
                </span>
              )}
              {incident.title}
            </Link>
            {incident.description && (
              <p className="max-w-md truncate text-xs text-muted-foreground">
                {incident.description}
              </p>
            )}
          </div>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      sortValue: (incident) => incidentStatusRank[incident.status],
      filterValue: (incident) => incident.status,
      filterOptions: INCIDENT_STATUS_OPTIONS,
      filterAnyLabel: "All statuses",
      cellClassName: "whitespace-nowrap text-sm",
      cell: (incident) => presentIncidentStatus(incident.status).label,
    },
    {
      id: "systems",
      header: "Systems",
      cellClassName: "text-sm text-muted-foreground",
      searchValue: (incident) => getSystemNames(incident.systemIds),
      cell: (incident) => (
        <span title={getSystemNames(incident.systemIds)}>
          {getSystemNames(incident.systemIds)}
        </span>
      ),
    },
    {
      id: "started",
      header: "Started",
      sortValue: (incident) => new Date(incident.createdAt).getTime(),
      cellClassName: "numeric whitespace-nowrap text-sm text-muted-foreground",
      cell: (incident) => <DateTimeText value={incident.createdAt} />,
    },
    {
      id: "actions",
      header: "",
      width: canManageAny ? "10rem" : "3rem",
      cell: (incident: IncidentWithSystems) => (
        <div className="flex items-center justify-end gap-1">
          {followButton(incident)}
          {rowActions(incident)}
        </div>
      ),
    },
  ];

  return (
    <PageLayout
      title="Incidents"
      subtitle="Open and recent incidents affecting your systems"
      actions={<FollowButton everything alertType={incidentAlertType} />}
      createAction={
        canCreate ? (
          <Tip
            plugin={incidentPluginMetadata}
            id="report"
            gate={{ procedure: incidentContract.createIncident }}
            title="Incidents are deliberate, not automatic"
            description={
              <>
                Incidents in Checkstack are events you open by hand for real,
                user-visible problems. They are not created from failing health
                checks. Report one for an outage you detected so it shows on the
                status page and its followers get notified.{" "}
                <IncidentLearnMore />
              </>
            }
            side="bottom"
            align="end"
          >
            <Button onClick={handleCreate}>
              <Plus className="mr-2 h-4 w-4" />
              Report incident
            </Button>
          </Tip>
        ) : undefined
      }
    >
      {/* While nothing is listed the empty state is the explanation. */}
      {canCreate && (incidents.length > 0 || filters.active || showResolved) && (
        <TipBanner
          plugin={incidentPluginMetadata}
          id="config.intro"
          gate={{ procedure: incidentContract.createIncident }}
          title="What an incident is"
          description={
            <>
              An incident is a record of a real outage that users notice. You
              open it yourself; failed health checks never create one. Open
              incidents show on your status pages and notify followers.{" "}
              <IncidentLearnMore />
            </>
          }
        />
      )}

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
        query={incidentsQuery}
        resource="incidents"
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
                  aria-label="Select all incidents"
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
                    onClick={() => void handleBulkResolve()}
                    disabled={resolvableSelected.length === 0}
                  >
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Resolve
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
              data={incidents}
              columns={columns}
              getRowId={(incident) => incident.id}
              filters={filters.state}
              onFiltersChange={filters.setState}
              onClearFilters={filters.clear}
              // "Show resolved" WIDENS the list (rows the endpoint excludes by
              // default), so it is not a facet; it sits beside the filters.
              filterExtras={
                <Label className="font-normal leading-normal flex items-center gap-2 whitespace-nowrap text-sm">
                  <Checkbox
                    checked={showResolved}
                    onCheckedChange={(checked) => setShowResolved(checked === true)}
                  />
                  Show resolved
                </Label>
              }
              searchPlaceholder="Search incidents..."
              getRowProps={(incident) => ({
                selected: selectedIds.has(incident.id),
                className: "hover:bg-surface-inset",
              })}
              // The list arrives already narrowed by the server, so an empty
              // `data` means either "none exist" or "none match". Suppressing
              // `emptyState` while a filter is active is what tells them apart.
              emptyState={
                filters.active || systemFilter ? undefined : (
                  <EmptyState
                    icon={<AlertTriangle className="size-10" />}
                    title={
                      listScope === "visible"
                        ? showResolved
                          ? "No incidents you can see"
                          : "No open incidents you can see"
                        : showResolved
                          ? "No incidents"
                          : "No open incidents"
                    }
                    description={
                      canCreate
                        ? "Incidents record real outages that users notice. Failed health checks never open one, so report it yourself when something is actually broken."
                        : listScope === "visible"
                          ? "Nothing you can see is being reported right now."
                          : "Nothing is being reported right now."
                    }
                    ownsCreateAction
                    actions={
                      canCreate ? (
                        <Button onClick={handleCreate}>
                          <Plus className="mr-2 h-4 w-4" />
                          Report incident
                        </Button>
                      ) : undefined
                    }
                  />
                )
              }
              noResultsState={
                <EmptyState
                  icon={<AlertTriangle className="size-10" />}
                  title="No incidents match your filters"
                  description="Resolved incidents are hidden unless you ask for them."
                  actions={
                    <Button variant="secondary" onClick={filters.clear}>
                      Clear filters
                    </Button>
                  }
                />
              }
              renderMobileCard={(incident) => {
                const incidentRef = incidentDisplayId({ incident });
                return (
                  <Panel
                    data-state={
                      selectedIds.has(incident.id) ? "selected" : undefined
                    }
                    className="data-[state=selected]:border-primary"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {canAccess(incident.id) && (
                          <Checkbox
                            checked={selectedIds.has(incident.id)}
                            onCheckedChange={() => toggleOne(incident.id)}
                            aria-label={`Select incident ${incident.title}`}
                          />
                        )}
                        <Link
                          to={detailHref(incident)}
                          className="min-w-0 truncate font-medium text-foreground hover:underline"
                        >
                          {incidentRef && (
                            <span className="mr-2 font-mono text-muted-foreground">
                              {incidentRef}
                            </span>
                          )}
                          {incident.title}
                        </Link>
                      </div>
                      <span className="shrink-0 text-sm">
                        {presentIncidentStatus(incident.status).label}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                      <SeverityCell severity={incident.severity} />
                      <span className="numeric text-xs text-muted-foreground">
                        <DateTimeText value={incident.createdAt} />
                      </span>
                    </div>
                    {incident.systemIds.length > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {getSystemNames(incident.systemIds)}
                      </p>
                    )}
                    <div className="mt-3 flex items-center gap-1">
                      {followButton(incident)}
                      {cardActions(incident)}
                    </div>
                  </Panel>
                );
              }}
            />
          </FollowStatesProvider>
        </>
        )}
      </QueryBoundary>

    </PageLayout>
  );
};

export const IncidentsPage = wrapInSuspense(IncidentsPageContent);
