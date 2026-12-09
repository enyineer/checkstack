import React from "react";
import { usePluginClient, useQuery } from "@checkstack/frontend-api";
import { NotificationApi } from "@checkstack/notification-common";
import {
  fetchSubscriptionStatusChunked,
  unionPrimaryGroupIds,
} from "./bulkSubscriptionStatus.logic";

/**
 * Shared subscription-status lookup for the catalog browse view. The provider
 * fetches the subscription status of EVERY visible bell's primary group ids in
 * one `getMySubscriptionStatus` request; each collapsed bell trigger then reads
 * its status from this context instead of firing its own per-bell request (the
 * N+1 this removes).
 */
export interface BulkSubscriptionStatusContextValue {
  /**
   * True when `groupId` is part of the bulk union — i.e. its subscription
   * status is covered by the shared query, so a bell need not fetch it itself.
   * Independent of whether the query has finished loading.
   */
  covers: (groupId: string) => boolean;
  /**
   * The caller's subscribed flag for `groupId` from the shared query. `false`
   * once loaded and not subscribed; `undefined` when the id is not covered or
   * the query has not resolved yet (a bell that treats undefined as `false`
   * matches the per-bell query's own loading behavior).
   */
  getStatus: (groupId: string) => boolean | undefined;
}

const BulkSubscriptionStatusContext =
  React.createContext<BulkSubscriptionStatusContextValue | null>(null);

/**
 * Optional accessor: returns the bulk context when a
 * {@link BulkSubscriptionStatusProvider} is mounted above (the catalog browse
 * view), or `null` on every other surface (the single-resource system-detail
 * bell), where each bell keeps its own per-bell query.
 */
export function useBulkSubscriptionStatusOptional(): BulkSubscriptionStatusContextValue | null {
  return React.useContext(BulkSubscriptionStatusContext);
}

export interface BulkSubscriptionStatusProviderProps {
  /**
   * Every resource currently rendered by the owning view, as the notification
   * target it belongs to (`targetTypeId`) and its key within that target. The
   * OWNING plugin derives these from its own target definitions (e.g. catalog
   * from `catalogSystemTarget`), so the notification platform stays ignorant of
   * any domain target. Keep the array referentially stable (`useMemo`).
   */
  resources: ReadonlyArray<{ targetTypeId: string; resourceKey: string }>;
  children?: React.ReactNode;
}

/**
 * Wraps a browse tree and provides the shared subscription-status lookup.
 * Renders `children` exactly once inside its context provider.
 *
 * The union of primary group ids is built from the visible resources and the
 * registered subscription specs: each resource contributes one group id per
 * matching-target spec. The whole union is fetched in a single request; per-row
 * bells read from it.
 */
export function BulkSubscriptionStatusProvider({
  resources,
  children,
}: BulkSubscriptionStatusProviderProps) {
  const notificationClient = usePluginClient(NotificationApi);

  const { data: specs = [] } = notificationClient.listSubscriptionSpecs.useQuery(
    {},
    { staleTime: 60_000 },
  );

  const unionGroupIds = React.useMemo(
    () => unionPrimaryGroupIds({ specs, resources }),
    [specs, resources],
  );

  const unionSet = React.useMemo(
    () => new Set(unionGroupIds),
    [unionGroupIds],
  );

  // Chunked: one oversized request would be rejected by the contract's cap
  // and silently show every bell as unsubscribed. The key starts with the
  // procedure key so plugin mutations (subscribe/unsubscribe) invalidate it.
  const { data: statusMap = {} } = useQuery({
    queryKey: [
      ["notification", "getMySubscriptionStatus"],
      { type: "bulk-chunked", input: { groupIds: unionGroupIds } },
    ],
    queryFn: () =>
      fetchSubscriptionStatusChunked({
        groupIds: unionGroupIds,
        fetchChunk: (groupIds) =>
          notificationClient.getMySubscriptionStatus.call({ groupIds }),
      }),
    enabled: unionGroupIds.length > 0,
    staleTime: 30_000,
  });

  const value = React.useMemo<BulkSubscriptionStatusContextValue>(
    () => ({
      covers: (groupId) => unionSet.has(groupId),
      getStatus: (groupId) =>
        unionSet.has(groupId) ? (statusMap[groupId] ?? false) : undefined,
    }),
    [unionSet, statusMap],
  );

  return (
    <BulkSubscriptionStatusContext.Provider value={value}>
      {children}
    </BulkSubscriptionStatusContext.Provider>
  );
}
