import { useMemo } from "react";
import {
  filterVisibleSettings,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import {
  useRegisteredSettings,
  type SettingsSectionLayout,
} from "@checkstack/frontend-api";
import { useGatePrincipal } from "@checkstack/auth-frontend";
import { resolveRegisteredPages } from "./settings-route.logic";

export interface SettingsModel {
  /** Every registered page (contributions merged). */
  allPages: ResolvedSettingsPage[];
  /** Pages and sections the caller may see. */
  visiblePages: ResolvedSettingsPage[];
  layouts: ReadonlyMap<string, SettingsSectionLayout>;
  /** Access facts are still loading (do not show "denied" yet). */
  loading: boolean;
  /** The caller is signed in. */
  isAuthenticated: boolean;
}

/**
 * The settings registry filtered for the current caller: ONE access-rules
 * query and ONE manageable-types query (shared with the sidebar), evaluated
 * through the same `evaluateGate` the palette and agents use.
 */
export function useSettingsModel(): SettingsModel {
  const settings = useRegisteredSettings();
  const { principal, loading } = useGatePrincipal();
  const registered = useMemo(
    () => resolveRegisteredPages({ settings }),
    [settings],
  );
  const visiblePages = useMemo(
    () => filterVisibleSettings({ pages: registered.pages, principal }),
    [registered, principal],
  );
  return {
    allPages: registered.pages,
    visiblePages,
    layouts: registered.layouts,
    loading,
    isAuthenticated: principal.isAuthenticated,
  };
}
