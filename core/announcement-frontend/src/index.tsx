import React from "react";
import {
  createFrontendPlugin,
  extensionScope,
  HomeSectionSlot,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import {
  announcementContract,
  announcementRoutes,
  pluginMetadata,
  announcementSettingsPage,
  ANNOUNCEMENTS_WIDGET_ID,
  AnnouncementsWidgetDtoSchema,
} from "@checkstack/announcement-common";
import { defineStatusWidgetRenderer } from "@checkstack/status-page-common";
import { resolveRoute } from "@checkstack/common";
import { Megaphone } from "lucide-react";
import { DashboardAnnouncements } from "./components/DashboardAnnouncements";
import { StatusAnnouncementsWidget } from "./components/StatusAnnouncementsWidget";

const ext = extensionScope(pluginMetadata);

/**
 * Home's lower-band "Announcements": dashboard-only announcements (the banner
 * above shows the rest). One line while Home is red.
 */
const HomeAnnouncements: React.FC<HomeSectionContext> = ({ collapsed, expand }) => (
  <DashboardAnnouncements skipShownAsBanner collapsed={collapsed} onExpand={expand} />
);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  settings: {
    pages: [
      {
        descriptor: announcementSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/AnnouncementManagePage").then((m) => ({
            default: m.AnnouncementManagePage,
          })),
        // The full-page editor (create and edit), same gate as the page.
        subRouteLoads: {
          "/new": () =>
            import("./pages/AnnouncementEditorPage").then((m) => ({
              default: m.AnnouncementEditorPage,
            })),
          "/:announcementId/edit": () =>
            import("./pages/AnnouncementEditorPage").then((m) => ({
              default: m.AnnouncementEditorPage,
            })),
        },
      },
    ],
  },
  extensions: [
    // "Dashboard" announcements show as cards in Home's lower band (the
    // "both" ones already show in the banner on every page). They fold to one
    // line while Home is red. The same cards stay available as a widget for
    // any dashboard.
    ext.slot(HomeSectionSlot, {
      id: "home.cards",
      reads: [announcementContract.getActiveAnnouncements],
      metadata: {
        id: "announcements",
        order: 500,
        band: "lower",
        title: "Announcements",
      },
      component: HomeAnnouncements,
    }),
    ext.dashboardWidget({
      id: "dashboard.cards",
      priority: 5,
      title: "Announcements",
      description: "Active announcements for your organization",
      icon: Megaphone,
      defaultSize: { w: 24, h: 4 },
      reads: [announcementContract.getActiveAnnouncements],
      component: DashboardAnnouncements,
    }),
    // Status-page "Announcements" widget renderer. The backend contributes the
    // widget TYPE + resolver; this draws the resolved public DTO.
    defineStatusWidgetRenderer({
      pluginMetadata,
      id: ANNOUNCEMENTS_WIDGET_ID,
      dtoSchema: AnnouncementsWidgetDtoSchema,
      component: StatusAnnouncementsWidget,
      // Announcements are written in Settings, not in the builder.
      manageLink: {
        label: "Manage announcements",
        href: resolveRoute(announcementRoutes.routes.manage),
      },
    }),
  ],
});

// Re-export components for direct use in App.tsx
export { AnnouncementBanner } from "./components/AnnouncementBanner";
