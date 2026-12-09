import { useAllPagesQuery, usePluginClient } from "@checkstack/frontend-api";
import { IncidentApi, type ListIncidentsFilters } from "@checkstack/incident-common";

/**
 * Every incident matching `filters`, read page by page (the list is
 * paginated server-side) and returned as one set, newest first. Use it where
 * the UI works over the whole list client-side (the searchable index, the
 * mention picker, a system's incident history); use `listIncidents.useQuery`
 * with `limit` / `offset` for a single page or a count (`total`).
 */
export function useAllIncidents({
  filters,
  enabled,
}: {
  filters: ListIncidentsFilters;
  enabled?: boolean;
}) {
  const client = usePluginClient(IncidentApi);
  return useAllPagesQuery({
    pluginId: IncidentApi.pluginId,
    procedure: "listIncidents",
    filters,
    enabled,
    fetchPage: ({ limit, offset }) =>
      client.listIncidents.call({ ...filters, limit, offset }),
  });
}
