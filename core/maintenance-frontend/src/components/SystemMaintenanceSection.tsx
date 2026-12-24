import { useAllMaintenances } from "../use-all-maintenances";
import React from "react";
import { Link, useNavigate } from "react-router";
import {
  accessApiRef,
  useApi,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { MaintenanceApi } from "../api";
import { maintenanceRoutes } from "@checkstack/maintenance-common";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  FROM_SYSTEM_PARAM,
  SystemTabSectionsSlot,
} from "@checkstack/catalog-common";
import {
  Button,
  EmptyState,
  LoadingSpinner,
  QueryBoundary,
  DataTable,
  timeColumn,
  type ListColumns,
} from "@checkstack/ui";
import { Plus } from "lucide-react";
import {
  maintenanceStatusRank,
  presentMaintenanceStatus,
} from "../utils/badges";
import { MaintenanceScheduleHero } from "./MaintenanceScheduleHero";
import {
  scheduleMaintenancePath,
  systemMaintenancesQueryInput,
} from "../system-hub.logic";

type Props = SlotContext<typeof SystemTabSectionsSlot>;

/**
 * Maintenance section of the system hub's Incidents tab: every maintenance
 * window of the system (active and scheduled first). Replaces the former
 * `/systems/:systemId/maintenance` history page.
 */
export const SystemMaintenanceSection: React.FC<Props> = ({ system }) => {
  const navigate = useNavigate();
  const systemId = system.id;
  const accessApi = useApi(accessApiRef);
  // Contract-derived: global maintenance managers AND team managers of this
  // system (the create procedure's `create.parent` gate).
  const { allowed: canSchedule } = accessApi.useProcedureAccess(
    MaintenanceApi.contract.createMaintenance,
  );

  // Same key as the section's state probe.
  const read = useAllMaintenances({
    filters: systemMaintenancesQueryInput({ systemId }),
  });
  // A filtered result (team grants) that is empty is "none you can see".
  const scope = read.state === "ready" ? read.scope : "all";

  // Sort: active maintenances (scheduled / in_progress) first, then by
  // creation date desc. Feeds the DataTable in this order; leaving
  // `defaultSort` unset preserves it until the user clicks a sortable header.
  const sortMaintenances = (items: MaintenanceWithSystems[]) =>
    items.toSorted((a, b) => {
      const aActive =
        a.status === "scheduled" || a.status === "in_progress" ? 0 : 1;
      const bActive =
        b.status === "scheduled" || b.status === "in_progress" ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const maintenanceHref = (maintenance: MaintenanceWithSystems): string =>
    `${resolveRoute(maintenanceRoutes.routes.detail, {
      maintenanceId: maintenance.id,
    })}?${FROM_SYSTEM_PARAM}=${encodeURIComponent(systemId)}`;

  const columns: ListColumns<MaintenanceWithSystems> = {
    status: {
      value: (maintenance) => {
        const { status, label } = presentMaintenanceStatus(maintenance.status);
        return { status, word: label };
      },
      sortValue: (maintenance) => maintenanceStatusRank[maintenance.status],
      width: "9rem",
    },
    name: {
      id: "title",
      text: (maintenance) => maintenance.title,
      to: maintenanceHref,
      description: (maintenance) => maintenance.description,
    },
    facts: [
      {
        id: "start",
        header: "Starts",
        priority: "high",
        card: true,
        width: "10rem",
        sortValue: (maintenance) => new Date(maintenance.startAt).getTime(),
        // The hero already carries the start time under the duration.
        cell: (maintenance) => (
          <MaintenanceScheduleHero
            startAt={maintenance.startAt}
            endAt={maintenance.endAt}
          />
        ),
      },
      timeColumn<MaintenanceWithSystems>({
        id: "end",
        header: "Ends",
        mode: "datetime",
        priority: "medium",
        value: (maintenance) => maintenance.endAt,
      }),
    ],
  };

  return (
    <div className="space-y-3" data-testid="system-maintenance-section">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Maintenance</h2>
        {canSchedule && (
          <Button variant="secondary" size="sm" asChild>
            <Link to={scheduleMaintenancePath({ systemId })}>
              <Plus className="mr-1 h-3.5 w-3.5" />
              Schedule maintenance
            </Link>
          </Button>
        )}
      </div>
      <QueryBoundary
        query={read}
        resource="maintenance windows"
        loading={
          <div className="flex justify-center py-8">
            <LoadingSpinner />
          </div>
        }
      >
        {(data) => (
      <DataTable
        noun={{ singular: "maintenance window", plural: "maintenance windows" }}
        data={sortMaintenances(data.items)}
        columns={columns}
        getRowId={(maintenance) => maintenance.id}
        onRowClick={(maintenance) => void navigate(maintenanceHref(maintenance))}
        emptyState={
          scope === "visible" ? (
            <EmptyState
              title="No maintenances you can see"
              description="No maintenance windows you can see are recorded for this system."
            />
          ) : (
            <EmptyState
              title="No maintenance history"
              description="This system has never had a planned maintenance window. When one is scheduled (or completes), it will appear here so you can see how often this system is taken offline and for how long."
            />
          )
        }
      />
        )}
      </QueryBoundary>
    </div>
  );
};
