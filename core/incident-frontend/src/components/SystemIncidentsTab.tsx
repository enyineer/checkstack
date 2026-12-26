import { useAllIncidents } from "../use-all-incidents";
import React from "react";
import { Link, useNavigate } from "react-router";
import {
  accessApiRef,
  useApi,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabsSlot } from "@checkstack/catalog-common";
import {
  incidentRoutes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import {
  Button,
  DataTable,
  EmptyState,
  QueryBoundary,
  timeColumn,
  type ListColumns,
  stripMarkdown,
} from "@checkstack/ui";
import { Plus } from "lucide-react";
import { IncidentApi } from "../api";
import { INCIDENT_EXPLAINED } from "../incidentTexts";
import { byUrgency } from "../pages/incidentsIndex.logic";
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

/** A shorter list is read faster than it is searched. */
const SEARCH_FROM_ROWS = 8;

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
  const open =
    read.state === "ready"
      ? read.data.items.filter((incident) => incident.status !== "resolved").length
      : 0;

  const incidentHref = (incident: IncidentWithSystems): string =>
    resolveRoute(incidentRoutes.routes.detail, { incidentId: incident.id });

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
      description: (incident) => incident.description && stripMarkdown(incident.description),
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
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="text-base font-semibold text-foreground">Incidents</h2>
          {open > 0 && <span className="text-sm text-muted-foreground">{open} open</span>}
        </div>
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
        kind="table"
      >
        {(data) => (
      <DataTable
        noun={{ singular: "incident", plural: "incidents" }}
        data={byUrgency({ items: data.items })}
        columns={columns}
        searchable={data.items.length >= SEARCH_FROM_ROWS}
        getRowId={(incident) => incident.id}
        onRowClick={(incident) => void navigate(incidentHref(incident))}
        emptyState={
          scope === "visible" ? (
            <EmptyState
              title="No incidents you can see"
              description="Nothing you can see was reported for this system."
            />
          ) : (
            <EmptyState
              title="No incidents yet"
              description={INCIDENT_EXPLAINED}
            />
          )
        }
      />
        )}
      </QueryBoundary>
    </section>
  );
};
