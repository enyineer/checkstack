import { readyData, useApi, usePluginClient } from "@checkstack/frontend-api";
import { authApiRef } from "@checkstack/auth-frontend/api";
import { pluginMetadata, qualifyTipId, TipsApi } from "@checkstack/tips-common";

/** The tip id the Get started checklist's "Not now" dismisses (tips-frontend). */
const GET_STARTED_TIP_ID = qualifyTipId({ plugin: pluginMetadata, id: "home-get-started" });

/**
 * Whether Home's Get started checklist is (still) on the page for the signed-in
 * person: they have not dismissed it. While the dismissals load, or when they
 * cannot be read, this is `false`, so a message is never hidden on a guess.
 *
 * Home folds its own "No systems yet" line into the checklist's first step
 * ("Add your first system") instead of stacking a second banner with the same
 * ask.
 */
export function useGetStartedShowing(): boolean {
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const signedIn = !!session?.user;
  const client = usePluginClient(TipsApi);
  const dismissed = readyData(
    client.listDismissed.useGatedQuery(undefined, {
      enabled: signedIn,
      staleTime: Number.POSITIVE_INFINITY,
    }),
  );
  if (!signedIn || !dismissed) return false;
  return !dismissed.dismissed.some((tip) => tip.tipId === GET_STARTED_TIP_ID);
}
