import React from "react";
import { Link, useLocation } from "react-router";
import { resolveRoute } from "@checkstack/common";
import type { SidebarModeContext } from "@checkstack/frontend-api";
import { aboutRoutes } from "@checkstack/about-common";
import { BackLink, cn, focusRing } from "@checkstack/ui";
import { parseSettingsPath } from "../settings-route.logic";
import { useSettingsModel } from "../useSettingsModel";
import { SettingsNav } from "./SettingsNav";
import { SettingsSearch } from "./SettingsSearch";

/**
 * The sidebar while the URL is under `/settings` (the `SidebarModeSlot`
 * filler): "Back to app" on top, "Search settings" (desktop; on a phone the
 * search sits at the top of the page body), the Personal / Organization /
 * Platform page list and the About link. It REPLACES the app sidebar's
 * contents; the shell keeps the column (width, scroll, mobile drawer).
 */
export function SettingsSidebar({
  mode,
  backTo,
  onNavigate,
}: SidebarModeContext): React.ReactElement {
  const { pathname } = useLocation();
  const model = useSettingsModel();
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
        activePageId={parseSettingsPath(pathname).pageId}
        onNavigate={onNavigate}
      />
      <div className="min-h-2 flex-1" />
      <Link
        to={resolveRoute(aboutRoutes.routes.page)}
        onClick={onNavigate}
        className={cn("px-2 text-sm text-link hover:underline", focusRing)}
      >
        About Checkstack
      </Link>
    </div>
  );
}
