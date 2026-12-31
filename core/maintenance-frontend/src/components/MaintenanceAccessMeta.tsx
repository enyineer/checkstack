import React from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  maintenanceAccess,
  maintenanceResourceTypes,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";

/**
 * Maintenance's own filler for `MaintenanceDetailsSlot`: a read-only "who can
 * change this" indicator for a maintenance. Built from auth's reusable
 * `ResourceManagedBy` and wired here (not in auth-frontend) so the platform
 * never imports the maintenance domain. Renders nothing when the maintenance is
 * not team-scoped or the viewer lacks teams.read.
 */
export const MaintenanceAccessMeta: React.FC<{
  maintenance: MaintenanceWithSystems;
}> = ({ maintenance }) => {
  const { canAccess } = useApi(accessApiRef).useResourceAccess({
    accessRule: maintenanceAccess.maintenance.manage,
    objectType: maintenanceResourceTypes.maintenance,
    resourceIds: [maintenance.id],
  });
  // The page then shows the editor, which lists the same teams.
  if (canAccess(maintenance.id)) return null;
  return (
    <ResourceManagedBy
      resourceType={maintenanceResourceTypes.maintenance}
      resourceId={maintenance.id}
      inheritedFrom={{
        parentType: catalogResourceTypes.system,
        parentIds: maintenance.systemIds,
        // Maintenances are operational records: any one system is enough.
        kind: "operational",
      }}
    />
  );
};
