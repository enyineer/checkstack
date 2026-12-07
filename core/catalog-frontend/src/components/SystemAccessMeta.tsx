import React from "react";
import { ResourceManagedBy } from "@checkstack/auth-frontend";
import { catalogResourceTypes, type System } from "@checkstack/catalog-common";

/**
 * Catalog's own filler for `SystemMetaSlot`: a read-only "who can change
 * this" indicator for a system, shown in the system detail sidebar. Built from
 * auth's reusable `ResourceManagedBy` and wired here (not in auth-frontend) so
 * the platform never imports the catalog domain. Renders nothing when the
 * system is not team-scoped or the viewer lacks teams.read.
 */
export const SystemAccessMeta: React.FC<{ system: System }> = ({ system }) => {
  return (
    <ResourceManagedBy
      resourceType={catalogResourceTypes.system}
      resourceId={system.id}
    />
  );
};
