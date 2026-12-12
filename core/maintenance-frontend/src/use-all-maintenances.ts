import { useAllPagesQuery, usePluginClient } from "@checkstack/frontend-api";
import {
  MaintenanceApi,
  type ListMaintenancesFilters,
} from "@checkstack/maintenance-common";

/**
 * Every maintenance matching `filters`, read page by page (the list is
 * paginated server-side) and returned as one set, latest start first. Use it
 * where the UI works over the whole list client-side (the searchable index,
 * the mention picker, a system's maintenance history); use
 * `listMaintenances.useGatedQuery` with `limit` / `offset` for a single page or a
 * count (`total`).
 */
export function useAllMaintenances({
  filters,
  enabled,
}: {
  filters: ListMaintenancesFilters;
  enabled?: boolean;
}) {
  const client = usePluginClient(MaintenanceApi);
  return useAllPagesQuery({
    pluginId: MaintenanceApi.pluginId,
    name: "listMaintenances",
    query: client.listMaintenances,
    filters,
    enabled,
  });
}
