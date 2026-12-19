import React from "react";
import { SystemIncidentBadgeDataProvider } from "./SystemIncidentBadgeData";

/**
 * Fills catalog's `CatalogBrowseDataBoundarySlot`: wraps the whole browse tree
 * in the bulk incident provider so the per-row incident badges read from
 * context instead of each issuing an RPC. `children` is optional only so the
 * component stays assignable to the slot context; catalog supplies it.
 */
export const CatalogBrowseIncidentBadgeDataFiller = ({
  systemIds,
  children,
}: {
  systemIds: string[];
  groupIds: string[];
  children?: React.ReactNode;
}) => (
  <SystemIncidentBadgeDataProvider systemIds={systemIds}>
    {children}
  </SystemIncidentBadgeDataProvider>
);
