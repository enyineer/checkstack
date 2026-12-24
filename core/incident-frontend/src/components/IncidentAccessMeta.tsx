import React from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  incidentAccess,
  incidentResourceTypes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";

/**
 * Incident's own filler for `IncidentDetailsSlot`: a read-only "who can manage
 * this" indicator for an incident. Built from auth's reusable
 * `ResourceManagedBy` and wired here (not in auth-frontend) so the platform
 * never imports the incident domain. Renders nothing when the incident is not
 * team-scoped or the viewer lacks teams.read.
 */
export const IncidentAccessMeta: React.FC<{ incident: IncidentWithSystems }> = ({
  incident,
}) => {
  const { canAccess } = useApi(accessApiRef).useResourceAccess({
    accessRule: incidentAccess.incident.manage,
    objectType: incidentResourceTypes.incident,
    resourceIds: [incident.id],
  });
  // The page then shows the editor, which lists the same teams.
  if (canAccess(incident.id)) return null;
  return (
    <ResourceManagedBy
      resourceType={incidentResourceTypes.incident}
      resourceId={incident.id}
      inheritedFrom={{
        parentType: catalogResourceTypes.system,
        parentIds: incident.systemIds,
        // Incidents are operational records: any one of their systems is enough.
        kind: "operational",
      }}
    />
  );
};
