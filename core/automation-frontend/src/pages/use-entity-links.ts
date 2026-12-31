import React from "react";
import {
  readyData,
  rpcApiRef,
  useApi,
  useGatedCustomQuery,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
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
 * The contributing extension declares the procedures its resolver reads
 * (`reads`), so the slot host already drops it for a caller who cannot read
 * them; the read is gated on the first of them (falling back to the
 * automation read the surrounding page already needs). A link is an
 * enhancement: a denied or failed read shows the raw ids, never an error.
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
  const gateProcedure =
    extensions.find((extension) => (extension.reads ?? []).length > 0)?.reads?.[0] ??
    AutomationApi.contract.listArtifacts;
  const read = useGatedCustomQuery({
    reads: gateProcedure,
    queryKey: [[pluginMetadata.pluginId, "entityLinks"], kind, ids],
    queryFn: () => resolveEntityLinks({ resolver, ids }),
    enabled: resolver !== undefined && ids.length > 0,
    staleTime: 60_000,
  });
  return readyData(read) ?? NO_LINKS;
}
