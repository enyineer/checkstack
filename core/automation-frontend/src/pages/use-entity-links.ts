import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  rpcApiRef,
  useApi,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  AutomationEntityLinkSlot,
  pluginMetadata,
  type AutomationEntityLink,
  type EntityRefKind,
} from "@checkstack/automation-common";
import { pickEntityLinkResolver, resolveEntityLinks } from "./entity-links.logic";

const NO_LINKS: Readonly<Record<string, AutomationEntityLink>> = {};

/**
 * Named links for entity ids of `kind` (e.g. artifact keys that are system
 * ids), from the plugin that owns the kind via {@link AutomationEntityLinkSlot}.
 * Ids that are not such entities are absent, so callers show them raw.
 *
 * The query key starts with the automation plugin id, so automation's own
 * mutations and signals refresh it like any other automation query.
 */
export function useEntityLinks({
  kind,
  ids,
}: {
  kind: EntityRefKind;
  /** Sorted, distinct ids (a stable query key). */
  ids: readonly string[];
}): Readonly<Record<string, AutomationEntityLink>> {
  const extensions = useSlotExtensions(AutomationEntityLinkSlot);
  const rpcApi = useApi(rpcApiRef);
  const resolver = React.useMemo(
    () => pickEntityLinkResolver({ extensions, kind, ctx: { rpcApi } }),
    [extensions, kind, rpcApi],
  );
  const query = useQuery({
    queryKey: [[pluginMetadata.pluginId, "entityLinks"], kind, ids],
    queryFn: () => resolveEntityLinks({ resolver, ids }),
    enabled: resolver !== undefined && ids.length > 0,
    staleTime: 60_000,
  });
  return query.data ?? NO_LINKS;
}
