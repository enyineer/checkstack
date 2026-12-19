import React from "react";
import { ScopeToTeamAction } from "@checkstack/auth-frontend";
import { catalogResourceTypes } from "@checkstack/catalog-common";

export interface ScopeSystemToTeamActionProps {
  systemId: string;
  systemName: string;
}

/**
 * Catalog's own filler for `CatalogSystemActionsSlot`: the per-system "Scope to
 * team" quick action. A thin adapter over auth's reusable
 * {@link ScopeToTeamAction} for `catalog.system`; the full per-team
 * Read/Manage/private controls remain in the system detail page's Team access
 * section. Wired here (not in auth-frontend) so the platform never imports the
 * catalog domain.
 */
export const ScopeSystemToTeamAction: React.FC<
  ScopeSystemToTeamActionProps
> = ({ systemId, systemName }) => (
  <ScopeToTeamAction
    resourceType={catalogResourceTypes.system}
    resourceId={systemId}
    resourceName={systemName}
    label="Scope this system to a team"
  />
);
