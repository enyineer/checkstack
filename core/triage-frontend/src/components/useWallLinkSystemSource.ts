import { useMemo, useRef } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { TriageApi, WALL_LINK_SYSTEM_PAGE_SIZE } from "@checkstack/triage-common";
import type { ResourcePickerProps } from "@checkstack/ui";
import {
  rememberNames,
  resolveRememberedSystems,
} from "../logic/systemPicker.logic";

/**
 * The `ResourcePicker` source for the systems a creator may freeze into a wall
 * link. Searches `triage.searchWallLinkSystems` on the server, a page at a
 * time, so a creator with thousands of readable systems can find any of them.
 * Every name the search returns is remembered (and reported through
 * `onNamesChange` for the links table), so a picked system keeps its name
 * after a later search no longer lists it.
 */
export function useWallLinkSystemSource({
  onNamesChange,
}: {
  onNamesChange?: (names: ReadonlyMap<string, string>) => void;
}): Pick<ResourcePickerProps, "search" | "resolveSelected"> {
  const client = usePluginClient(TriageApi);
  // Read through refs so the callbacks stay stable (the picker re-runs its
  // lookups when they change).
  const clientRef = useRef(client);
  clientRef.current = client;
  const onNamesChangeRef = useRef(onNamesChange);
  onNamesChangeRef.current = onNamesChange;
  const namesRef = useRef<ReadonlyMap<string, string>>(new Map());

  return useMemo(
    () => ({
      search: async ({ query, offset }: { query: string; offset: number }) => {
        const trimmed = query.trim();
        const page = await clientRef.current.searchWallLinkSystems.call({
          query: trimmed === "" ? undefined : trimmed,
          limit: WALL_LINK_SYSTEM_PAGE_SIZE,
          offset,
        });
        namesRef.current = rememberNames({
          known: namesRef.current,
          systems: page.systems,
        });
        onNamesChangeRef.current?.(namesRef.current);
        return { items: page.systems, hasMore: page.hasMore };
      },
      resolveSelected: async (ids: string[]) =>
        resolveRememberedSystems({ ids, names: namesRef.current }),
    }),
    [],
  );
}
