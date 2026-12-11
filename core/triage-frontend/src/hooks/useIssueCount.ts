import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { TriageApi, triageContract } from "@checkstack/triage-common";
import { useHomePreferences } from "./useHomePreferences";

/**
 * The Home badge / favicon counter in the user's SAVED scope (server side, so
 * every device agrees; a `?scope=` link only changes the page, never this).
 * Badge and favicon share ONE query (same input), so react-query fetches it
 * once, and it waits for the saved preference so it never counts in the wrong
 * scope first. `TRIAGE_ISSUES_CHANGED` invalidates it live (the signal
 * auto-invalidator covers the triage plugin's own queries).
 */
export function useIssueCount() {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(triageContract.getIssueCount);
  const { preferences, isLoading } = useHomePreferences();
  const client = usePluginClient(TriageApi);
  return client.getIssueCount.useQuery(
    { scope: preferences?.scope ?? undefined },
    { enabled: allowed && !isLoading, staleTime: 30_000 },
  );
}
