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
  DataTable,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  timeColumn,
  type ListColumns,
} from "@checkstack/ui";
import { Plus } from "lucide-react";
import { IncidentApi } from "../api";
import { sortIncidentHistory } from "../utils/incident.logic";
import {
  getIncidentSeverityBadge,
  incidentSeverityRank,
  incidentStatusRank,
  presentIncidentStatus,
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

  const incidentHref = (incident: IncidentWithSystems): string =>
    `${resolveRoute(incidentRoutes.routes.detail, {
      incidentId: incident.id,
    })}?${FROM_SYSTEM_PARAM}=${encodeURIComponent(system.id)}`;

  const columns: ListColumns<IncidentWithSystems> = {
    status: {
      value: (incident) => ({
        status: "neutral",
        word: presentIncidentStatus(incident.status).label,
      }),
      // Lifecycle first, then how bad it is.
      sortValue: (incident) =>
        incidentStatusRank[incident.status] * 10 +
        incidentSeverityRank[incident.severity],
      width: "9rem",
    },
    name: {
      id: "title",
      text: (incident) => incident.title,
      to: incidentHref,
      badge: (incident) => getIncidentSeverityBadge(incident.severity),
      description: (incident) => incident.description,
    },
    facts: [
      timeColumn<IncidentWithSystems>({
        id: "created",
        header: "Started",
        value: (incident) => incident.createdAt,
      }),
    ],
  };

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
        noun={{ singular: "incident", plural: "incidents" }}
        data={sortIncidentHistory(data.items)}
        columns={columns}
        getRowId={(incident) => incident.id}
        onRowClick={(incident) => void navigate(incidentHref(incident))}
        emptyState={
          scope === "visible" ? (
            <EmptyState
              title="No incidents you can see"
              description="No incidents you can see have been reported for this system."
            />
          ) : (
            <EmptyState
              title="Clean record"
              description="No incidents have been reported for this system. Incidents are created by hand when a real outage or user-visible issue happens. They are not generated from failing health checks."
            />
          )
        }
      />
        )}
      </QueryBoundary>
    </section>
  );
};
