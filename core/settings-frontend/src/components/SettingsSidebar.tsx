import React, { useMemo, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router";
import { pluginRegistry, type SidebarModeContext } from "@checkstack/frontend-api";
import { BackLink } from "@checkstack/ui";
import { activeSettingsPageId } from "../settings-route.logic";
import { useSettingsModel } from "../useSettingsModel";
import { SettingsNav } from "./SettingsNav";
import { SettingsSearch } from "./SettingsSearch";

const subscribeRegistry = (onChange: () => void) =>
  pluginRegistry.subscribe(onChange);
const readRoutes = () => pluginRegistry.getAllRoutes();

/**
 * The sidebar while the URL is under `/settings` (the `SidebarModeSlot`
 * filler): "Back to app" on top, "Search settings" (desktop; on a phone the
 * search sits at the top of the page body) and the page list by group. It
 * REPLACES the app sidebar's contents; the shell keeps the column (width, scroll, mobile drawer).
 */
export function SettingsSidebar({
  mode,
  backTo,
  onNavigate,
}: SidebarModeContext): React.ReactElement {
  const { pathname } = useLocation();
  const model = useSettingsModel();
  const routes = useSyncExternalStore(subscribeRegistry, readRoutes);
  const activePageId = useMemo(
    () =>
      activeSettingsPageId({
        pathname,
        pageIds: new Set(model.allPages.map((page) => page.id)),
        routes,
      }),
    [pathname, model.allPages, routes],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <BackLink asChild className="min-h-[34px] px-2 font-bold text-foreground">
        <Link to={backTo} onClick={onNavigate} data-tour="nav:settings:back">
          Back to app
        </Link>
      </BackLink>
      {mode === "docked" && <SettingsSearch pages={model.visiblePages} />}
      <SettingsNav
        pages={model.visiblePages}
        activePageId={activePageId}
        onNavigate={onNavigate}
      />
    </div>
  );
}
