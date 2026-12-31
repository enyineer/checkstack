import {
  useAllPagesQuery,
  useCachedAllPages,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  type AutomationListItem,
  type AutomationStatus,
} from "@checkstack/automation-common";

/** What narrows the list on the server; both narrowings are optional. */
export type AutomationListFilters = {
  status?: AutomationStatus;
  systemId?: string;
};

const LIST = { pluginId: AutomationApi.pluginId, name: "listAutomations" } as const;

/**
 * Every automation matching `filters`, read page by page and returned as one
 * set: the list searches and groups over all of them, and a run names its
 * automation from it. `cached` patches the same answer for an optimistic write.
 */
export function useAllAutomations({ filters }: { filters: AutomationListFilters }) {
  const client = usePluginClient(AutomationApi);
  return {
    query: useAllPagesQuery({
      ...LIST,
      query: client.listAutomations,
      filters,
      // Changing a filter keeps the list on screen while the new rows load.
      keepPrevious: true,
    }),
    cached: useCachedAllPages<AutomationListItem>({ ...LIST, filters }),
  };
}
