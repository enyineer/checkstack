import { resolveRoute, systemFilterHref } from "@checkstack/common";
import { maintenanceRoutes } from "@checkstack/maintenance-common";
import type {
  SystemSituation,
  SystemSituationMaintenance,
  SystemTabState,
} from "@checkstack/catalog-common";

/**
 * The ONE query input the Maintenance section body and its state probe share,
 * so the tab badge costs no extra request.
 */
export function systemMaintenancesQueryInput({
  systemId,
}: {
  systemId: string;
}) {
  return { systemId, includeCompleted: true } as const;
}

/**
 * What the section reports to the Incidents tab: only that it has content. The
 * badge of that tab counts open incidents, and planned work is not one.
 */
export function maintenanceSectionState({
  maintenances,
  loading,
}: {
  maintenances: ReadonlyArray<unknown> | undefined;
  loading: boolean;
}): SystemTabState {
  return { visible: (maintenances?.length ?? 0) > 0, loading };
}

/**
 * Path of the "Schedule maintenance" editor page, with `systemId` (when given)
 * pre-selected as an affected system.
 */
export function scheduleMaintenancePath({
  systemId,
}: {
  systemId?: string;
}): string {
  return systemId
    ? systemFilterHref({ route: maintenanceRoutes.routes.create, systemId })
    : resolveRoute(maintenanceRoutes.routes.create);
}

/** The running maintenance window the banner's primary action opens. */
export function pickActiveMaintenance({
  situation,
}: {
  situation: SystemSituation | undefined;
}): SystemSituationMaintenance | undefined {
  return situation?.response.maintenances.find(
    (maintenance) => maintenance.status === "in_progress",
  );
}
