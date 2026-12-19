import React, { useMemo } from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";

/**
 * Health check's own filler for `HealthCheckConfigDetailsSlot`: a read-only
 * "who can change this" indicator for a health-check configuration, including
 * the access it inherits from the systems it is assigned to ("via System X
 * (Team Y, Responder)"). A check is configuration: reading it needs a role on
 * any assigned system, changing it needs a role on every one. Built from auth's
 * reusable `ResourceManagedBy` and wired here (not in auth-frontend) so the
 * platform never imports the health-check domain. Renders nothing when there is
 * nothing to show or the viewer is not signed in.
 */
export const HealthCheckConfigAccessMeta: React.FC<{
  configurationId: string;
}> = ({ configurationId }) => {
  const client = usePluginClient(HealthCheckApi);
  // `readyData`: the inherited-from parents only (none while unknown).
  const assignments = readyData(
    client.getConfigurationAssignments.useGatedQuery({ configurationId }),
  );
  const systemKey = (assignments ?? []).map((a) => a.systemId).toSorted().join(",");
  const parentIds = useMemo(
    () => (systemKey ? systemKey.split(",") : []),
    [systemKey],
  );
  return (
    <ResourceManagedBy
      resourceType={healthCheckResourceTypes.configuration}
      resourceId={configurationId}
      inheritedFrom={{
        parentType: catalogResourceTypes.system,
        parentIds,
        kind: "configuration",
      }}
    />
  );
};
