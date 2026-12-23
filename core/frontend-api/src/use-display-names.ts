import { useMemo } from "react";
import { useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { StoredText, Text } from "@checkstack/common";
import {
  createBatchLoader,
  getDisplayNameNamespace,
  namespaceNoun,
  resolveDefinitionNames,
  type DefinitionNameEntry,
  type DefinitionNameRequest,
  type ResolvedDefinitionName,
} from "./display-names";
import { usePluginClientFactory, type PluginClientFactory } from "./orpc-query";

type Loader = { load: (id: string) => Promise<Text | StoredText | undefined> };

/** @perCopy A loader only batches requests: another copy sends its own batch. */
const loaders = new WeakMap<QueryClient, Map<string, Loader>>();

/** ONE loader per (query client, namespace): every row of the page shares it. */
function loaderFor({
  queryClient,
  namespace,
  client,
}: {
  queryClient: QueryClient;
  namespace: string;
  client: PluginClientFactory;
}): Loader | undefined {
  let byNamespace = loaders.get(queryClient);
  if (!byNamespace) {
    byNamespace = new Map();
    loaders.set(queryClient, byNamespace);
  }
  const existing = byNamespace.get(namespace);
  if (existing) return existing;
  const def = getDisplayNameNamespace({ namespace });
  if (!def) return undefined;
  const created = createBatchLoader<Text | StoredText>({
    batch: async (ids) => new Map(Object.entries(await def.resolve({ ids, client }))),
  });
  byNamespace.set(namespace, created);
  return created;
}

/**
 * Display names of many ids of one namespace, with the resolution order and
 * the "#n" numbering of unknown ids. One lookup per distinct id (react-query
 * dedupes identical lookups), coalesced into ONE resolver call per namespace.
 * The `namespace` must stay the same for the life of the calling component.
 */
export function useDefinitionNameLookup({
  namespace,
  requests,
}: {
  namespace: string;
  requests: DefinitionNameRequest[];
}): ResolvedDefinitionName[] {
  const queryClient = useQueryClient();
  const client = usePluginClientFactory();
  const registered = getDisplayNameNamespace({ namespace }) !== undefined;
  const requestsKey = requests.map((r) => `${r.saved ? "s" : "l"}:${r.id}`).join("\u0000");
  // Ids with a saved label need no lookup at all.
  const lookupIds = useMemo(
    () => [...new Set(requests.filter((r) => !r.saved).map((r) => r.id))],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by content
    [requestsKey],
  );
  const results = useQueries({
    queries: lookupIds.map((id) => ({
      queryKey: ["checkstack", "display-name", namespace, id],
      queryFn: async (): Promise<{ name: Text | StoredText | null }> => {
        const loader = loaderFor({ queryClient, namespace, client });
        const name = loader ? await loader.load(id) : undefined;
        return { name: name ?? null };
      },
      enabled: registered,
      staleTime: 5 * 60_000,
    })),
  });
  const entries = new Map<string, DefinitionNameEntry>();
  for (const [index, id] of lookupIds.entries()) {
    const result = results[index];
    if (!registered || result?.isError) entries.set(id, { status: "unknown" });
    else if (result?.data === undefined) entries.set(id, { status: "loading" });
    else if (result.data.name === null) entries.set(id, { status: "unknown" });
    else entries.set(id, { status: "known", name: result.data.name });
  }
  return resolveDefinitionNames({ requests, entries, noun: namespaceNoun({ namespace }) });
}
