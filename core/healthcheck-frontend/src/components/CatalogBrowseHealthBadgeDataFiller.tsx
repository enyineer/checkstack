import React from "react";
import { useGlobalScopeOptional } from "@checkstack/frontend-api";
import { SystemHealthBadgeDataProvider } from "./SystemHealthBadgeData";

/**
 * Fills catalog's `CatalogBrowseDataBoundarySlot`: wraps the whole browse tree
 * in the bulk health provider, keyed on every visible system id, so the per-row
 * health badges read from context instead of each issuing an RPC (the browse
 * view's N+1).
 *
 * `children` is typed OPTIONAL so the component stays assignable to the slot
 * context (which declares only `systemIds` / `groupIds`); catalog supplies the
 * actual children when it folds this filler around the tree.
 */
export const CatalogBrowseHealthBadgeDataFiller = ({
  systemIds,
  children,
}: {
  systemIds: string[];
  groupIds: string[];
  children?: React.ReactNode;
}) => {
  // The browse view is scoped to the selected environment, so its health is
  // that environment's slice too.
  const environmentId = useGlobalScopeOptional()?.environmentId ?? null;
  return (
    <SystemHealthBadgeDataProvider
      systemIds={systemIds}
      environmentId={environmentId}
    >
      {children}
    </SystemHealthBadgeDataProvider>
  );
};
