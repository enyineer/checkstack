import { cn, standaloneLinkClass } from "@checkstack/ui";
import React from "react";
import { Link } from "react-router";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import {
  catalogAccess,
  catalogEditSystemHref,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import type { TriageOwnerAssignContext } from "@checkstack/triage-common";

/**
 * "Assign" next to "No owning team" in Home's table (fills triage's
 * `TriageOwnerAssignSlot`; triage cannot import the catalog). A link to the
 * system's Settings tab, where ownership is set, shown ONLY to a caller who
 * may manage THAT system. The verdict is resolved once over every listed
 * system (`visibleSystemIds`), so all rows share one deduped query.
 */
export const OwnerAssignLink: React.FC<TriageOwnerAssignContext> = ({
  systemId,
  systemName,
  visibleSystemIds,
}) => {
  const { canAccess } = useApi(accessApiRef).useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: [...visibleSystemIds],
  });
  if (!canAccess(systemId)) return null;
  return (
    <Link
      to={catalogEditSystemHref({ systemId })}
      aria-label={`Assign an owning team to ${systemName}`}
      className={cn(standaloneLinkClass, "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      Assign
    </Link>
  );
};
