import { useEffect, useMemo } from "react";
import type { PaletteResultsContext } from "@checkstack/frontend-api";
import { useRecent, useRoutes } from "../hooks";
import { hrefForTarget } from "../nav-target.logic";
import {
  RECENT_PALETTE_SOURCE_ID,
  recentPaletteResults,
} from "./recent-palette.logic";

/**
 * Feeds the command palette its Recent rows (`PaletteResultsSlot`): the same
 * server list the sidebar shows, so a resource the user can no longer read
 * never appears here either.
 */
export function RecentPaletteSource({ query, onResults }: PaletteResultsContext) {
  const routes = useRoutes();
  const recent = useRecent();
  const results = useMemo(
    () =>
      recentPaletteResults({
        items: recent.items,
        hrefOf: (item) => {
          const full = recent.items.find((candidate) => candidate.key === item.key);
          return full
            ? hrefForTarget({ target: full.target, routes })
            : undefined;
        },
        query,
      }),
    [recent.items, routes, query],
  );
  useEffect(() => {
    onResults({ sourceId: RECENT_PALETTE_SOURCE_ID, results });
    return () => onResults({ sourceId: RECENT_PALETTE_SOURCE_ID, results: [] });
  }, [results, onResults]);
  return null;
}
