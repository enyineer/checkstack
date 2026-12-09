import { useMemo } from "react";
import {
  filterVisibleSettings,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import {
  useRegisteredSettings,
  type SettingsSectionLayout,
} from "@checkstack/frontend-api";
import { useAccessRules, useManageableTypes } from "@checkstack/auth-frontend";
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
 * through the same `evaluateSettingsGate` the palette and agents use.
 */
export function useSettingsModel(): SettingsModel {
  const settings = useRegisteredSettings();
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, loading } =
    useAccessRules();
  const { types, loading: typesLoading } = useManageableTypes();
  const registered = useMemo(
    () => resolveRegisteredPages({ settings }),
    [settings],
  );
  const visiblePages = useMemo(
    () =>
      filterVisibleSettings({
        pages: registered.pages,
        principal: {
          accessRules,
          isAuthenticated,
          isInAnyTeam,
          managesAnyTeam,
          manageableTypes: new Set(types),
        },
      }),
    [registered, accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, types],
  );
  return {
    allPages: registered.pages,
    visiblePages,
    layouts: registered.layouts,
    loading: loading || (isAuthenticated && typesLoading),
    isAuthenticated,
  };
}
