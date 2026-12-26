import React from "react";
import { SystemMaintenanceBadgeDataProvider } from "./SystemMaintenanceBadgeData";

/**
 * Fills catalog's `CatalogBrowseDataBoundarySlot`: wraps the whole browse tree
 * in the bulk maintenance provider so the per-row maintenance badges read from
 * context instead of each issuing an RPC. `children` is optional only so the
 * component stays assignable to the slot context; catalog supplies it.
 */
export const CatalogBrowseMaintenanceBadgeDataFiller = ({
  systemIds,
  children,
}: {
  systemIds: string[];
  groupIds: string[];
  children?: React.ReactNode;
}) => (
  <SystemMaintenanceBadgeDataProvider systemIds={systemIds}>
    {children}
  </SystemMaintenanceBadgeDataProvider>
);
