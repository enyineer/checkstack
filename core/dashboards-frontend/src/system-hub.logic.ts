import { resolveRoute } from "@checkstack/common";
import { SystemTabIds, catalogRoutes } from "@checkstack/catalog-common";

/** The `?action=` value that opens the create dialog on arrival. */
export const ADD_DASHBOARD_INTENT = "add";

/** The Dashboards tab of a system with its create dialog open. */
export function addDashboardHref({ systemId }: { systemId: string }): string {
  return `${resolveRoute(catalogRoutes.routes.systemTab, {
    systemId,
    tab: SystemTabIds.dashboards,
  })}?action=${ADD_DASHBOARD_INTENT}`;
}

/** Whether the URL asks the tab to open its create dialog. */
export function wantsNewDashboard({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): boolean {
  return searchParams.get("action") === ADD_DASHBOARD_INTENT;
}
