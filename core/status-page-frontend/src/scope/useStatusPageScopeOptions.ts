import {
  rpcApiRef,
  useApi,
  useGatedCustomQuery,
  useSlotExtensions,
  type GatedRead,
} from "@checkstack/frontend-api";
import {
  StatusPageApi,
  StatusPageScopeSourceSlot,
  type StatusPageScopeOptions,
} from "@checkstack/status-page-common";
import { collectScopeLoaders, mergeScopeOptions } from "./scope-options.logic";

/**
 * The systems / groups / environments the builder's scope pickers offer,
 * loaded from whatever plugin contributes them through
 * `StatusPageScopeSourceSlot` (the catalog). The status page never imports
 * the domain that owns them.
 *
 * Gated like the builder's other authoring helpers (`listWidgetTypes`: the
 * page read rule or any team grant on a page); each contributor declares its
 * own `reads`, so the slot host leaves out a source the caller may not read.
 * Returns the read itself: a failed load is not "nothing to pick".
 */
export function useStatusPageScopeOptions(): GatedRead<StatusPageScopeOptions> {
  const extensions = useSlotExtensions(StatusPageScopeSourceSlot);
  const rpcApi = useApi(rpcApiRef);
  return useGatedCustomQuery({
    reads: StatusPageApi.contract.listWidgetTypes,
    queryKey: [
      "statuspage.builder.scope-options",
      extensions.map((extension) => extension.id),
    ],
    queryFn: async () => {
      const loaders = collectScopeLoaders({ extensions });
      const parts = await Promise.all(
        loaders.map((load) => load({ rpcApi })),
      );
      return mergeScopeOptions({ parts });
    },
  });
}
