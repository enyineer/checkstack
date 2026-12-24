import React from "react";
import { BulkScopeToTeamAction } from "@checkstack/auth-frontend";
import { catalogResourceTypes } from "@checkstack/catalog-common";

export interface BulkScopeToTeamSystemsProps {
  /** Selected systems from the catalog bulk-action bar. */
  systems: Array<{ id: string; name: string }>;
  /** Clear the catalog selection after a successful apply. */
  onDone: () => void;
}

/**
 * Catalog's own filler for `CatalogSystemBulkActionsSlot`: a "Scope to team"
 * button in the systems multi-select bar. A thin adapter over auth's reusable
 * {@link BulkScopeToTeamAction} for `catalog.system`. Wired here (not in
 * auth-frontend) so the platform never imports the catalog domain.
 */
export const BulkScopeToTeamSystems: React.FC<BulkScopeToTeamSystemsProps> = ({
  systems,
  onDone,
}) => (
  <BulkScopeToTeamAction
    resourceType={catalogResourceTypes.system}
    noun="system"
    resources={systems}
    onDone={onDone}
  />
);
