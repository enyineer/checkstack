import { useAllPagesQuery, usePluginClient } from "@checkstack/frontend-api";
import { IncidentApi, type ListIncidentsFilters } from "@checkstack/incident-common";

/**
 * Every incident matching `filters`, read page by page (the list is
 * paginated server-side) and returned as one set, newest first. Use it where
 * the UI works over the whole list client-side (the searchable index, the
 * mention picker, a system's incident history); use `listIncidents.useGatedQuery`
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
    name: "listIncidents",
    query: client.listIncidents,
    filters,
    enabled,
    // Toggling "Show resolved" (or a status facet) keeps the table and its
    // controls on screen while the new rows load, instead of swapping the
    // whole page for a spinner.
    keepPrevious: true,
  });
}
