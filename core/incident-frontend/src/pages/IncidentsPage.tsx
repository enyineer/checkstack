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
  RowAction,
  Checkbox,
  useConfirm,
  PageLayout,
  StatusGlyph,
  resolveSystemLabel,
  QueryBoundary,
} from "@checkstack/ui";
import {
  Plus,
  AlertTriangle,
  Trash2,
  Edit2,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { IncidentEditor } from "../components/IncidentEditor";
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
  const [showResolved, setShowResolved] = useState(false);
  const systemFilter = readSystemFilter({ searchParams });

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIncident, setEditingIncident] = useState<
    IncidentWithSystems | undefined
  >();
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

  // Systems to pre-select when the create editor opens by deep link.
  const [presetSystemIds, setPresetSystemIds] = useState<string[]>([]);
  const editorPreset = useMemo(() => ({ systemIds: presetSystemIds }), [presetSystemIds]);

  // ?action=create (command palette, a system's "Report incident"), optionally
  // carrying ?system= (or the legacy ?systemId=) to pre-select that system.
  useEffect(() => {
    if (searchParams.get("action") === "create" && canCreate) {
      const systemId = readSystemFilter({ searchParams });
      setPresetSystemIds(systemId ? [systemId] : []);
      setEditingIncident(undefined);
      setEditorOpen(true);
      const next = withoutSystemFilter({ searchParams });
      next.delete("action");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canCreate, setSearchParams]);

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
    const confirmed = await confirm({
      title: "Delete incident",
      description: "Delete this incident? This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const handleResolve = async (id: string) => {
    const confirmed = await confirm({
      title: "Resolve incident",
      description: "Mark this incident as resolved?",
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

  const handleCreate = () => {
    setPresetSystemIds(systemFilter ? [systemFilter] : []);
    setEditingIncident(undefined);
    setEditorOpen(true);
  };

  const handleEdit = (incident: IncidentWithSystems) => {
    setEditingIncident(incident);
    setEditorOpen(true);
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
            icon={Trash2}
            label={`Delete ${incident.title}`}
            tone="destructive"
            onClick={() => void handleDelete(incident.id)}
          />
        )}
      </RowActions>
    ) : null;

  const columns: DataTableColumn<IncidentWithSystems>[] = [
    ...(canManageAny
      ? [
          {
            id: "select",
            width: "2rem",
            header: "",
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
        const displayId = incidentDisplayId({ incident });
        return (
          <div className="min-w-0">
            <Link
              to={detailHref(incident)}
              className="font-medium text-foreground hover:underline"
            >
              {displayId && (
                <span className="mr-2 font-mono text-muted-foreground">
                  {displayId}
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
      cellClassName: "font-mono text-sm text-muted-foreground",
      searchValue: (incident) => getSystemNames(incident.systemIds),
      cell: (incident) => getSystemNames(incident.systemIds),
    },
    {
      id: "started",
      header: "Started",
      sortValue: (incident) => new Date(incident.createdAt).getTime(),
      cellClassName: "numeric whitespace-nowrap text-sm text-muted-foreground",
      cell: (incident) =>
        formatDistanceToNow(new Date(incident.createdAt), { addSuffix: true }),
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
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <FollowButton everything alertType={incidentAlertType} />
          {canCreate && (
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
          )}
        </div>
      }
    >
      {canCreate && (
        <TipBanner
          plugin={incidentPluginMetadata}
          id="config.intro"
          gate={{ procedure: incidentContract.createIncident }}
          title="What an incident is"
          description={
            <>
              An incident is a manual record of a real, user-visible outage. You
              open it by hand - Checkstack never creates one from a failed
              health check - so it surfaces on the status page and reaches
              its followers. <IncidentLearnMore />
            </>
          }
        />
      )}

      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-mono">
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
          {canManageAny && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card px-4 py-2">
              <label className="flex items-center gap-2 text-sm">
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
              </label>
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
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleBulkDelete()}
                    disabled={deletableSelected.length === 0}
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive/90"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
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
            </div>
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
                <label className="flex items-center gap-2 whitespace-nowrap text-sm">
                  <Checkbox
                    checked={showResolved}
                    onCheckedChange={(checked) => setShowResolved(checked === true)}
                  />
                  Show resolved
                </label>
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
                        ? "Incidents record real, user-visible problems. Checkstack does not open them from failed health checks, because not every failed check is an outage. Report one by hand when something is actually broken."
                        : listScope === "visible"
                          ? "Nothing you can see is being reported right now."
                          : "Nothing is being reported right now."
                    }
                    actions={
                      canCreate ? (
                        <Button variant="secondary" onClick={handleCreate}>
                          <Plus className="mr-2 h-4 w-4" />
                          Report incident manually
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
                const displayId = incidentDisplayId({ incident });
                return (
                  <div
                    data-state={
                      selectedIds.has(incident.id) ? "selected" : undefined
                    }
                    className="rounded-md border border-border bg-card p-3 data-[state=selected]:border-primary"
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
                          {displayId && (
                            <span className="mr-2 font-mono text-muted-foreground">
                              {displayId}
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
                        {formatDistanceToNow(new Date(incident.createdAt), {
                          addSuffix: true,
                        })}
                      </span>
                    </div>
                    {incident.systemIds.length > 0 && (
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {getSystemNames(incident.systemIds)}
                      </p>
                    )}
                    <div className="mt-3 flex items-center gap-1">
                      {followButton(incident)}
                      {rowActions(incident)}
                    </div>
                  </div>
                );
              }}
            />
          </FollowStatesProvider>
        </>
        )}
      </QueryBoundary>

      <IncidentEditor
        preset={editorPreset}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        incident={editingIncident}
        onSave={() => setEditorOpen(false)}
        // Follow-through (UX critic M16): updates are posted on the incident
        // itself, so a new incident opens there.
        onCreated={(created) =>
          navigate(
            resolveRoute(incidentRoutes.routes.detail, { incidentId: created.id }),
          )
        }
      />
    </PageLayout>
  );
};

export const IncidentsPage = wrapInSuspense(IncidentsPageContent);
