import { useMemo } from "react";
import { fetchApiRef, readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  pluginMetadata,
  UsageReportingApi,
} from "@checkstack/usage-reporting-common";
import {
  createKeepaliveSender,
  type KeepaliveProcedure,
} from "./logic/keepalive";

/**
 * A sender that survives the page closing (keepalive fetch, cookies included).
 * Use it for the final flush on `pagehide` / hidden / unmount; the regular
 * mutation stays the channel for the periodic flush.
 */
export function useKeepaliveSender({
  procedure,
}: {
  procedure: KeepaliveProcedure;
}): (input: unknown) => void {
  const fetchApi = useApi(fetchApiRef);
  return useMemo(
    () =>
      createKeepaliveSender({
        pluginId: pluginMetadata.pluginId,
        procedure,
        pluginFetch: (path, init) =>
          fetchApi.forPlugin(pluginMetadata.pluginId).fetch(path, init),
      }),
    [fetchApi, procedure],
  );
}

/** Whether a user is signed in (usage reporting never runs for visitors). */
export function useSignedIn(): boolean {
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  return session?.user !== undefined;
}

/** How long a read of the status is reused before it is fetched again. */
const STATUS_STALE_MS = 5 * 60_000;

/**
 * The usage reporting status; fetched for signed-in users only. `data` is the
 * ready status or `undefined` (loading, failed, denied): every consumer treats
 * a missing status as "do nothing" (no consent prompt, no recording), the
 * neutral fallback. `read` is the full gated read for a consumer that must
 * tell a failure apart.
 */
export function useUsageReportingStatus() {
  const signedIn = useSignedIn();
  const client = usePluginClient(UsageReportingApi);
  const read = client.getStatus.useGatedQuery(undefined, {
    enabled: signedIn,
    staleTime: STATUS_STALE_MS,
  });
  return { signedIn, data: readyData(read), read };
}
