import { useAllMaintenances } from "../use-all-maintenances";
import { useEffect } from "react";
import {
  filterMentionCandidates,
  readyData,
  setMentionResolve,
  setMentionSearch,
  usePluginClient,
} from "@checkstack/frontend-api";
import { MaintenanceApi } from "../api";
import { MAINTENANCE_MENTION_TYPE } from "../utils/mentions";

/**
 * Headless component that installs maintenance search for the `#` mention
 * picker, plus the VIEWABILITY half that decides whether an already-written
 * reference renders as a link. See `IncidentMentionRegistrar` for why routing,
 * search and viewability are registered separately, why the list is filtered in
 * memory, and why viewability does not reuse the search list.
 */
export const MaintenanceMentionRegistrar = () => {
  const maintenanceClient = usePluginClient(MaintenanceApi);

  // `listMaintenances` post-filters by the caller's grants, so the picker can
  // only ever offer windows this user may read.
  //
  // COMPLETED and CANCELLED windows are included, for the same reason resolved
  // incidents are (see `IncidentMentionRegistrar`): a finished window is a
  // perfectly normal thing to reference afterwards.
  // `filterMentionCandidates` sorts them behind everything still live.
  const read = useAllMaintenances({ filters: { includeCompleted: true } });
  // Picker options have a neutral fallback (no suggestions), not an empty state.
  const data = readyData(read);

  useEffect(() => {
    const candidates = (data?.items ?? []).map((maintenance) => ({
      id: maintenance.id,
      label: maintenance.title,
      description: `Maintenance - ${maintenance.status}`,
      // `scheduled` and `in_progress` are live; a completed or cancelled
      // window is done with.
      isActive:
        maintenance.status === "scheduled" ||
        maintenance.status === "in_progress",
    }));

    setMentionSearch({
      type: MAINTENANCE_MENTION_TYPE,
      search: async ({ query }) => filterMentionCandidates({ candidates, query }),
    });
  }, [data]);

  // Installed once: it closes over the CLIENT, not over query data.
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- this registers a global mention resolver, not editable component state; keep the client dependency so a changed client gets a current resolver.
  useEffect(() => {
    setMentionResolve({
      type: MAINTENANCE_MENTION_TYPE,
      resolveRefs: async ({ ids }) => {
        const result = await maintenanceClient.resolveMaintenanceRefs.call({
          ids,
        });
        return result.maintenances.map((maintenance) => maintenance.id);
      },
    });
  }, [maintenanceClient]);

  return <></>;
};
