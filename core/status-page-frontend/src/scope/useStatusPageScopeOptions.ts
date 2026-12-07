import { useQuery } from "@tanstack/react-query";
import {
  rpcApiRef,
  useApi,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import {
  StatusPageScopeSourceSlot,
  type StatusPageScopeOptions,
} from "@checkstack/status-page-common";
import {
  collectScopeLoaders,
  EMPTY_SCOPE_OPTIONS,
  mergeScopeOptions,
} from "./scope-options.logic";

/**
 * The systems / groups / environments the builder's scope pickers offer,
 * loaded from whatever plugin contributes them through
 * `StatusPageScopeSourceSlot` (the catalog). The status page never imports
 * the domain that owns them.
 */
export function useStatusPageScopeOptions(): StatusPageScopeOptions {
  const extensions = useSlotExtensions(StatusPageScopeSourceSlot);
  const rpcApi = useApi(rpcApiRef);
  const { data } = useQuery({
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
  return data ?? EMPTY_SCOPE_OPTIONS;
}
