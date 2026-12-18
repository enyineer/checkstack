import React from "react";
import { Link, useLocation } from "react-router";
import { ArrowLeft } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import type { SidebarModeContext } from "@checkstack/frontend-api";
import { aboutRoutes } from "@checkstack/about-common";
import { cn, focusRing } from "@checkstack/ui";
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
      <Link
        to={backTo}
        onClick={onNavigate}
        data-tour="nav:settings:back"
        className={cn(
          "flex min-h-[34px] items-center gap-2 rounded px-2 text-sm font-bold text-foreground hover:bg-hover",
          focusRing,
        )}
      >
        <ArrowLeft
          className="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span>Back to app</span>
      </Link>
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
