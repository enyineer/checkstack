import { useMemo, useSyncExternalStore } from "react";
import {
  filterVisibleSettings,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import {
  pluginRegistry,
  useRegisteredSettings,
  type SettingsSectionLayout,
} from "@checkstack/frontend-api";
import { useGatePrincipal } from "@checkstack/auth-frontend";
import {
  resolveRegisteredPages,
  settingsRouteLinks,
  type SettingsRouteLink,
} from "./settings-route.logic";

export interface SettingsModel {
  /** Every registered page (contributions merged). */
  allPages: ResolvedSettingsPage[];
  /** Pages and sections the caller may see. */
  visiblePages: ResolvedSettingsPage[];
  /** Plugin pages placed under a settings section by route, that the caller may open. */
  visibleLinks: SettingsRouteLink[];
  layouts: ReadonlyMap<string, SettingsSectionLayout>;
  /** Access facts are still loading (do not show "denied" yet). */
  loading: boolean;
  /** The caller is signed in. */
  isAuthenticated: boolean;
}

const subscribeRoutes = (onChange: () => void) =>
  pluginRegistry.subscribe(onChange);
// Memoized per registry version: a stable snapshot between changes, and a new
// one when a plugin registers at runtime (e.g. after a Plugin Manager install).
const getRoutes = () => pluginRegistry.getAllRoutes();

/**
 * The settings registry filtered for the current caller: ONE access-rules
 * query and ONE manageable-types query (shared with the sidebar), evaluated
 * through the same `evaluateGate` the palette and agents use.
 */
export function useSettingsModel(): SettingsModel {
  const settings = useRegisteredSettings();
  const routes = useSyncExternalStore(subscribeRoutes, getRoutes);
  const { principal, loading } = useGatePrincipal();
  const registered = useMemo(
    () => resolveRegisteredPages({ settings }),
    [settings],
  );
  const visiblePages = useMemo(
    () => filterVisibleSettings({ pages: registered.pages, principal }),
    [registered, principal],
  );
  const visibleLinks = useMemo(
    () => settingsRouteLinks({ routes, principal }),
    [routes, principal],
  );
  return {
    allPages: registered.pages,
    visiblePages,
    visibleLinks,
    layouts: registered.layouts,
    loading,
    isAuthenticated: principal.isAuthenticated,
  };
}
