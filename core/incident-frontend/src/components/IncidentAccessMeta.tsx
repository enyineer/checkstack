import React from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  incidentResourceTypes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";

/**
 * Incident's own filler for `IncidentDetailsSlot`: a read-only "who can change
 * this" indicator for an incident. Built from auth's reusable
 * `ResourceManagedBy` and wired here (not in auth-frontend) so the platform
 * never imports the incident domain. Renders nothing when the incident is not
 * team-scoped or the viewer lacks teams.read.
 */
export const IncidentAccessMeta: React.FC<{ incident: IncidentWithSystems }> = ({
  incident,
}) => {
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
