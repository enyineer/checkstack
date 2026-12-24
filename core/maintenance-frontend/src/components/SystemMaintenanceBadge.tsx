import React from "react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  systemBadgeOrderClass,
} from "@checkstack/catalog-common";
import { MaintenanceApi } from "../api";
import { type MaintenanceWithSystems } from "@checkstack/maintenance-common";
import { StatusBadge } from "@checkstack/ui";
import { useSystemMaintenanceBadgeDataOptional } from "./SystemMaintenanceBadgeData";

type Props = SlotContext<typeof SystemStateBadgesSlot>;

/**
 * Checks if any maintenance is currently in progress.
 */
function hasActiveMaintenance(maintenances: MaintenanceWithSystems[]): boolean {
  return maintenances.some((m) => m.status === "in_progress");
}

/**
 * Displays a maintenance badge for a system when it has an active maintenance.
 * Shows nothing if no active maintenance.
 *
 * When rendered within SystemMaintenanceBadgeDataProvider, uses bulk-fetched data.
 * Otherwise, falls back to individual fetch.
 *
 * Realtime updates arrive via the SignalAutoInvalidator (auto-invalidates
 * `[["maintenance"]]` queries when MAINTENANCE_UPDATED fires).
 */
export const SystemMaintenanceBadge: React.FC<Props> = ({
  system,
  resolvedStatus,
  statusShown,
}) => {
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const badgeData = useSystemMaintenanceBadgeDataOptional();

  const providerMaintenances = badgeData?.getMaintenances(system?.id ?? "");
  const providerHasActive = providerMaintenances
    ? hasActiveMaintenance(providerMaintenances)
    : false;

  const read = maintenanceClient.getMaintenancesForSystem.useGatedQuery(
    { systemId: system?.id ?? "" },
    { enabled: !badgeData && !!system?.id }
  );
  // A badge only signals a present window; no badge for a failed read.
  const maintenances = readyData(read);

  const localHasActive = maintenances
    ? hasActiveMaintenance(maintenances)
    : false;

  const hasActive = badgeData ? providerHasActive : localHasActive;

  if (!hasActive) return;
  // The status beside it already says "Maintenance".
  if (statusShown && resolvedStatus === "maintenance") return;
  return (
    <StatusBadge
      status="maintenance"
      size="sm"
      label="Under maintenance"
      className={systemBadgeOrderClass({ status: "maintenance" })}
    />
  );
};
