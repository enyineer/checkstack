import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { TriageApi, triageAccess } from "@checkstack/triage-common";
import { useStoredScope } from "./useHomeScope";

/**
 * The Home badge / favicon counter in the user's chosen scope. Badge and
 * favicon share ONE query (same input), so react-query fetches it once.
 * `TRIAGE_ISSUES_CHANGED` invalidates it live (the signal auto-invalidator
 * covers the triage plugin's own queries).
 */
export function useIssueCount() {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useAccess(triageAccess.issues);
  const scope = useStoredScope();
  const client = usePluginClient(TriageApi);
  return client.getIssueCount.useQuery(
    { scope },
    { enabled: allowed, staleTime: 30_000 },
  );
}
