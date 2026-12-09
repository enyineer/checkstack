import { useMemo, useSyncExternalStore } from "react";
import {
  iaTrail,
  isNavEntryVisible,
  pluginRegistry,
} from "@checkstack/frontend-api";
import { useAccessRules, useManageableTypes } from "@checkstack/auth-frontend";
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
 * gated exactly like the sidebar.
 */
export function usePageIndex(): PageIndexEntry[] {
  const routes = useSyncExternalStore(subscribe, getRoutes);
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam } =
    useAccessRules();
  const { types } = useManageableTypes();
  return useMemo(() => {
    const tree = pluginRegistry.getIaTree();
    const manageableTypes = new Set(types);
    return buildPageIndex({
      routes: routes.filter((route) => route.chrome !== "none"),
      isVisible: (indexable) => {
        const route = routes.find((candidate) => candidate.id === indexable.id);
        if (!route) return false;
        return isNavEntryVisible({
          nav: route.nav ?? {
            accessRule: route.accessRule,
            manageCapability: route.manageCapability,
          },
          accessRules,
          isAuthenticated,
          isInAnyTeam,
          managesAnyTeam,
          manageableTypes,
        });
      },
      contextOf: (route) => {
        const trail = iaTrail({ tree, routeId: route.id });
        const context = trail.slice(0, -1).map((item) => item.label);
        return context.length > 0 ? context.join(" > ") : undefined;
      },
    });
  }, [routes, accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, types]);
}

/** Page results for a palette query. */
export function usePageResults({ query }: { query: string }): SearchResult[] {
  const entries = usePageIndex();
  return useMemo(
    () => searchPageIndex({ entries, query }),
    [entries, query],
  );
}
