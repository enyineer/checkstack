import { createRegisteredContext } from "@checkstack/frontend-api";
import React, { useContext, useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  refKey,
  type FollowState,
  type FollowSubject,
} from "@checkstack/notification-common";

/**
 * Follow state for many resources in ONE request. Wrap a list or table whose
 * rows render `<FollowButton>`s and pass every row's subject; each button
 * reads its state from here instead of fetching its own.
 *
 * ```tsx
 * const items = useMemo(() => systems.map((s) => followRef(catalogSystemTarget, s.id)), [systems]);
 * <FollowStatesProvider items={items}>{rows}</FollowStatesProvider>
 * ```
 */
interface FollowStatesContextValue {
  states: ReadonlyMap<string, FollowState>;
  loading: boolean;
}

const FollowStatesContext = createRegisteredContext<FollowStatesContextValue | undefined>(
  "notification-frontend.FollowStatesContext",
);

const MAX_ITEMS = 500;

export function FollowStatesProvider({
  items,
  children,
}: {
  items: readonly FollowSubject[];
  children: React.ReactNode;
}) {
  const client = usePluginClient(NotificationApi);
  const unique = useMemo(
    () => [...new Map(items.map((i) => [refKey(i), i])).values()].slice(0, MAX_ITEMS),
    [items],
  );
  const read = client.getFollowStates.useGatedQuery(
    { items: unique },
    { enabled: unique.length > 0, staleTime: 30_000 },
  );
  // A button without a known state renders as "Follow" (its own action
  // still reports failures); this is not an empty state.
  const data = readyData(read);
  const isLoading = read.state === "loading";
  const value = useMemo<FollowStatesContextValue>(
    () => ({
      states: new Map((data ?? []).map((s) => [refKey(s), s])),
      loading: isLoading,
    }),
    [data, isLoading],
  );
  return <FollowStatesContext.Provider value={value}>{children}</FollowStatesContext.Provider>;
}

/**
 * The follow state of one resource: from the surrounding
 * `FollowStatesProvider` when it has it, else fetched on its own.
 */
export function useFollowState(subject: FollowSubject): {
  state: FollowState | undefined;
  loading: boolean;
} {
  const client = usePluginClient(NotificationApi);
  const bulk = useContext(FollowStatesContext);
  const key = refKey(subject);
  const fromBulk = bulk?.states.get(key);
  const coveredByBulk = bulk !== undefined && (fromBulk !== undefined || bulk.loading);
  // The query key hashes the input by value, so a new object per render
  // does not refetch.
  const read = client.getFollowStates.useGatedQuery(
    { items: [subject] },
    { enabled: !coveredByBulk, staleTime: 30_000 },
  );
  if (coveredByBulk) return { state: fromBulk, loading: bulk.loading };
  return { state: readyData(read)?.[0], loading: read.state === "loading" };
}
