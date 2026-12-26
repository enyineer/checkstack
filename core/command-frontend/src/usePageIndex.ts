import { useMemo, useSyncExternalStore } from "react";
import { evaluateGate, resolveText } from "@checkstack/common";
import { iaTrail, pluginRegistry } from "@checkstack/frontend-api";
import { useGatePrincipal } from "@checkstack/auth-frontend";
import type { SearchResult } from "@checkstack/command-common";
import {
  buildPageIndex,
  searchPageIndex,
  type PageIndexEntry,
} from "./page-index.logic";

const subscribe = (onChange: () => void) => pluginRegistry.subscribe(onChange);
const getRoutes = () => pluginRegistry.getAllRoutes();

/**
 * The palette's page index for the current user: every page they can open
 * from the sidebar or settings (plus param-less child pages and sections),
 * gated by the same `evaluateGate` verdict as the route guard and the sidebar.
 */
export function usePageIndex(): PageIndexEntry[] {
  const routes = useSyncExternalStore(subscribe, getRoutes);
  const { principal } = useGatePrincipal();
  return useMemo(() => {
    const tree = pluginRegistry.getIaTree();
    const byId = new Map(routes.map((route) => [route.id, route]));
    return buildPageIndex({
      routes: routes.filter((route) => route.chrome !== "none"),
      isVisible: (indexable) => {
        const route = byId.get(indexable.id);
        return route !== undefined && evaluateGate({ gate: route.gate, principal });
      },
      contextOf: (route) => {
        const trail = iaTrail({ tree, routeId: route.id });
        const context = trail.slice(0, -1).map((item) => resolveText(item.label));
        return context.length > 0 ? context.join(" > ") : undefined;
      },
    });
  }, [routes, principal]);
}

/** Page results for a palette query. */
export function usePageResults({ query }: { query: string }): SearchResult[] {
  const entries = usePageIndex();
  return useMemo(
    () => searchPageIndex({ entries, query }),
    [entries, query],
  );
}
