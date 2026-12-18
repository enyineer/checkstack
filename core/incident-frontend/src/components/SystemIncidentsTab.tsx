import { useAllIncidents } from "../use-all-incidents";
import React from "react";
import { Link, useNavigate } from "react-router";
import {
  accessApiRef,
  useApi,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  FROM_SYSTEM_PARAM,
  SystemTabsSlot,
} from "@checkstack/catalog-common";
import {
  incidentRoutes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import {
  Button,
  ClickableCard,
  DataTable,
  EmptyState,
  LoadingSpinner,
  ListEmptyState,
  QueryBoundary,
  type DataTableColumn,
} from "@checkstack/ui";
import { Clock, Plus } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { IncidentApi } from "../api";
import { sortIncidentHistory } from "../utils/incident.logic";
import {
  getIncidentSeverityBadge,
  getIncidentStatusBadge,
  incidentSeverityRank,
  incidentStatusRank,
} from "../utils/badges";
import {
  declareIncidentHref,
  systemIncidentsQueryInput,
} from "../system-hub.logic";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The system hub's Incidents tab: every incident reported against the system
 * (open first), plus a "Report incident" shortcut for whoever may create one.
 * Replaces the former `/systems/:systemId/incidents` history page; the
 * maintenance plugin adds its own section below this list.
 */
export const SystemIncidentsTab: React.FC<Props> = ({ system }) => {
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  // Contract-derived: a global incident manager AND a team manager of this
  // system (the create procedure's `create.parent` gate) may report.
  const { allowed: canReport } = accessApi.useProcedureAccess(
    IncidentApi.contract.createIncident,
  );

  // Same key as the tab's state probe, so the badge and the body share it.
  const read = useAllIncidents({
    filters: systemIncidentsQueryInput({ systemId: system.id }),
  });
  // A filtered result (team grants) that is empty is "none you can see".
  const scope = read.state === "ready" ? read.scope : "all";

  const openIncident = (incident: IncidentWithSystems): void => {
    navigate(
      `${resolveRoute(incidentRoutes.routes.detail, {
        incidentId: incident.id,
      })}?${FROM_SYSTEM_PARAM}=${encodeURIComponent(system.id)}`,
    );
  };

  const columns: DataTableColumn<IncidentWithSystems>[] = [
    {
      id: "title",
      header: "Title",
      sortValue: (incident) => incident.title,
      searchValue: (incident) => incident.title,
      cell: (incident) => (
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            {incident.title}
          </p>
          {incident.description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
              {incident.description}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "severity",
      header: "Severity",
      sortValue: (incident) => incidentSeverityRank[incident.severity],
      cell: (incident) => getIncidentSeverityBadge(incident.severity),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (incident) => incidentStatusRank[incident.status],
      cell: (incident) => getIncidentStatusBadge(incident.status),
    },
    {
      id: "created",
      header: "Created",
      sortValue: (incident) => new Date(incident.createdAt).getTime(),
      cell: (incident) => (
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" />
          <span className="tabular-nums">
            {formatDistanceToNow(new Date(incident.createdAt), {
              addSuffix: true,
            })}
          </span>
        </div>
      ),
    },
  ];

  return (
    <section className="space-y-3" data-testid="system-incidents-tab">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Incidents</h2>
        {canReport && (
          <Button variant="secondary" size="sm" asChild>
            <Link to={declareIncidentHref({ systemId: system.id })}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              Report incident
            </Link>
          </Button>
        )}
      </div>
      <QueryBoundary
        query={read}
        resource="incidents"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) => (
      <DataTable
        data={sortIncidentHistory(data.items)}
        columns={columns}
        getRowId={(incident) => incident.id}
        searchPlaceholder="Search incidents..."
        onRowClick={openIncident}
        emptyState={
          scope === "visible" ? (
            <EmptyState
              title="No incidents you can see"
              description="No incidents you can see have been reported for this system."
            />
          ) : (
            <EmptyState
              title="Clean record"
              description="No incidents have been reported for this system. Incidents are created by hand when a real outage or user-visible issue happens - they are not generated from failing health checks."
            />
          )
        }
        noResultsState={
          <ListEmptyState
            resource="incidents"
            description="No incidents match your search."
          />
        }
        renderMobileCard={(incident) => (
          <ClickableCard
            label={`Open ${incident.title}`}
            className="rounded-lg border border-border bg-card p-3 text-card-foreground"
            onActivate={() => openIncident(incident)}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate font-semibold text-foreground">
                {incident.title}
              </p>
              {getIncidentStatusBadge(incident.status)}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {getIncidentSeverityBadge(incident.severity)}
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />
                <span className="tabular-nums">
                  {formatDistanceToNow(new Date(incident.createdAt), {
                    addSuffix: true,
                  })}
                </span>
              </span>
            </div>
          </ClickableCard>
        )}
      />
        )}
      </QueryBoundary>
    </section>
  );
};
