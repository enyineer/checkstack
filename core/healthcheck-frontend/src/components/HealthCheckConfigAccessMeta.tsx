import React from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";

/**
 * Health check's own filler for `HealthCheckConfigDetailsSlot`: a read-only
 * "who can change this" indicator for a health-check configuration. Built from
 * auth's reusable `ResourceManagedBy` and wired here (not in auth-frontend) so
 * the platform never imports the health-check domain. Renders nothing when the
 * configuration is not team-scoped or the viewer lacks teams.read.
 */
export const HealthCheckConfigAccessMeta: React.FC<{
  configurationId: string;
}> = ({ configurationId }) => {
  return (
    <ResourceManagedBy
      resourceType={healthCheckResourceTypes.configuration}
      resourceId={configurationId}
    />
  );
};
