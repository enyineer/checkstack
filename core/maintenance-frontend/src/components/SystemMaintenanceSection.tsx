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
import { SystemTabSectionsSlot } from "@checkstack/catalog-common";
import {
  Button,
  EmptyState,
  QueryBoundary,
  DataTable,
  timeColumn,
  type ListColumns,
  stripMarkdown,
} from "@checkstack/ui";
import { Plus } from "lucide-react";
import {
  maintenanceStatusRank,
  presentMaintenanceStatus,
} from "../utils/badges";
import { MAINTENANCE_EXPLAINED } from "../maintenanceTexts";
import { byNextUp } from "../pages/maintenancesIndex.logic";
import { formatWindowDuration, windowLengthMs } from "../utils/duration";
import {
  scheduleMaintenancePath,
  systemMaintenancesQueryInput,
} from "../system-hub.logic";

type Props = SlotContext<typeof SystemTabSectionsSlot>;

/** A shorter list is read faster than it is searched. */
const SEARCH_FROM_ROWS = 8;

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

  const maintenanceHref = (maintenance: MaintenanceWithSystems): string =>
    resolveRoute(maintenanceRoutes.routes.detail, { maintenanceId: maintenance.id });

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
      description: (maintenance) => maintenance.description && stripMarkdown(maintenance.description),
    },
    facts: [
      timeColumn<MaintenanceWithSystems>({
        id: "start",
        header: "Start",
        mode: "datetime",
        priority: "high",
        width: "11rem",
        value: (maintenance) => maintenance.startAt,
      }),
      timeColumn<MaintenanceWithSystems>({
        id: "end",
        header: "End",
        mode: "datetime",
        priority: "medium",
        width: "11rem",
        value: (maintenance) => maintenance.endAt,
      }),
      {
        id: "length",
        header: "Length",
        priority: "low",
        card: true,
        sortValue: (maintenance) => windowLengthMs(maintenance),
        cell: (maintenance) => formatWindowDuration(windowLengthMs(maintenance)),
      },
    ],
  };

  return (
    <div className="space-y-3" data-testid="system-maintenance-section">
      {/* The page around it heads the section "Maintenance". */}
      <div className="flex justify-end empty:hidden">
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
        kind="table"
      >
        {(data) => (
      <DataTable
        noun={{ singular: "maintenance window", plural: "maintenance windows" }}
        data={byNextUp({ items: data.items })}
        columns={columns}
        searchable={data.items.length >= SEARCH_FROM_ROWS}
        getRowId={(maintenance) => maintenance.id}
        onRowClick={(maintenance) => void navigate(maintenanceHref(maintenance))}
        emptyState={
          scope === "visible" ? (
            <EmptyState
              title="No maintenance you can see"
              description="Nothing you can see was planned for this system."
            />
          ) : (
            <EmptyState
              title="No maintenance yet"
              description={MAINTENANCE_EXPLAINED}
            />
          )
        }
      />
        )}
      </QueryBoundary>
    </div>
  );
};
