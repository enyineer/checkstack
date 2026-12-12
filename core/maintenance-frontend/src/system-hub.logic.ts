import { systemFilterHref } from "@checkstack/common";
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
 * Section state for the Incidents tab badge: maintenance windows add to the
 * total; they are never counted as problems (planned work is not an outage).
 */
export function maintenanceSectionState({
  maintenances,
  loading,
}: {
  maintenances: ReadonlyArray<unknown> | undefined;
  loading: boolean;
}): SystemTabState {
  const count = maintenances?.length ?? 0;
  return { visible: count > 0, count, loading };
}

/** Href of the maintenance editor, pre-scoped to one system. */
export function scheduleMaintenanceHref({
  systemId,
}: {
  systemId: string;
}): string {
  return systemFilterHref({
    route: maintenanceRoutes.routes.overview,
    systemId,
    query: { action: "create" },
  });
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
