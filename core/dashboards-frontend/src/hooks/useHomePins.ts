import { useMemo } from "react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { DashboardsApi, type HomePins } from "@checkstack/dashboards-common";

export interface HomePinsState {
  /** False for guests: they have no Home pins and see none of this. */
  signedIn: boolean;
  loading: boolean;
  /** The pins read failed: show the error, never "nothing pinned". */
  error: Error | undefined;
  /** Re-run the pins read. */
  refetch: () => Promise<unknown>;
  pins: HomePins | undefined;
  /** The ids Home shows, in order (the user's own, or the default pins). */
  pinnedIds: string[];
  /** The organization's default pins the caller can open, in order. */
  globalIds: string[];
  /** May the caller change the default pins for everyone? */
  canSetGlobal: boolean;
  pending: boolean;
  /** Save the complete ordered list as the caller's own pins. */
  saveMine: (ids: string[]) => Promise<void>;
  /** Drop the caller's own pins (back to the default pins). */
  resetMine: () => Promise<void>;
  /** Save the complete ordered list as the default pins for everyone. */
  saveGlobal: (ids: string[]) => Promise<void>;
}

/**
 * The caller's Home pins and the mutations that change them. Every save takes
 * the COMPLETE new list; saving while Home shows the default pins makes the
 * edited copy the caller's own list. Same-plugin mutations refresh the query
 * on their own.
 */
export function useHomePins(): HomePinsState {
  const client = usePluginClient(DashboardsApi);
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated, loading: authLoading } = accessApi.useIsAuthenticated();
  // Signed-in only (a `user` procedure): the gate keeps guests from calling it.
  const read = client.getHomePins.useGatedQuery({});
  const data = readyData(read);
  const fail = "Failed to change your Home";
  const setMine = client.setMyHomePins.useMutation({ toast: { fail } });
  const resetMineMutation = client.resetMyHomePins.useMutation({ toast: { fail } });
  const setGlobal = client.setGlobalHomePins.useGatedMutation({
    toast: { fail: "Failed to change the pins for everyone" },
  });

  const pinnedIds = useMemo(() => data?.dashboards.map((d) => d.id) ?? [], [data]);
  const globalIds = useMemo(() => data?.globalDashboards.map((d) => d.id) ?? [], [data]);

  return {
    signedIn: isAuthenticated,
    loading: authLoading || (isAuthenticated && read.state === "loading"),
    error: read.state === "error" ? read.error : undefined,
    refetch: read.refetch,
    pins: data,
    pinnedIds,
    globalIds,
    canSetGlobal: isAuthenticated && setGlobal.allowed,
    pending: setMine.isPending || resetMineMutation.isPending || setGlobal.isPending,
    saveMine: async (ids) => {
      await setMine.mutateAsync({ dashboardIds: ids });
    },
    resetMine: async () => {
      await resetMineMutation.mutateAsync({});
    },
    saveGlobal: async (ids) => {
      await setGlobal.mutateAsync({ dashboardIds: ids });
    },
  };
}
