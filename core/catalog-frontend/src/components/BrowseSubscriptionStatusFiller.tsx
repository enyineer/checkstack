import React from "react";
import {
  catalogGroupTarget,
  catalogSystemTarget,
  type CatalogBrowseDataBoundarySlotContext,
} from "@checkstack/catalog-common";
import { BulkSubscriptionStatusProvider } from "@checkstack/notification-frontend";

/** The notification resources the browse view renders, keyed by catalog targets. */
export function browseSubscriptionResources({
  systemIds,
  groupIds,
}: CatalogBrowseDataBoundarySlotContext) {
  // `keyOf` derives the resource key from each id. Only the key-bearing field is
  // read (`systemId` / `groupId`); the label fields are irrelevant to the key, so
  // a placeholder name satisfies the resource shape without affecting it.
  return [
    ...systemIds.map((systemId) => ({
      targetTypeId: catalogSystemTarget.targetTypeId,
      resourceKey: catalogSystemTarget.keyOf({ systemId, systemName: "" }),
    })),
    ...groupIds.map((groupId) => ({
      targetTypeId: catalogGroupTarget.targetTypeId,
      resourceKey: catalogGroupTarget.keyOf({ groupId, groupName: "" }),
    })),
  ];
}

/**
 * Fills the catalog browse view's data boundary: wraps the whole browse tree in
 * the notification platform's bulk subscription-status provider so every system
 * row's / group header's collapsed notification bell reads its subscribed state
 * from ONE shared query instead of firing its own per-bell request (the N+1).
 * Catalog supplies its own notification targets here; the notification platform
 * never imports the catalog. Eager so the provider is in place before the first
 * bell renders.
 */
export const BrowseSubscriptionStatusFiller: React.FC<
  CatalogBrowseDataBoundarySlotContext & { children?: React.ReactNode }
> = ({ systemIds, groupIds, children }) => {
  const resources = React.useMemo(
    () => browseSubscriptionResources({ systemIds, groupIds }),
    [systemIds, groupIds],
  );
  return (
    <BulkSubscriptionStatusProvider resources={resources}>
      {children}
    </BulkSubscriptionStatusProvider>
  );
};
