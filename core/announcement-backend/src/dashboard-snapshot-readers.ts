import type { DashboardWidgetSnapshotReader } from "@checkstack/dashboards-backend";
import type { TableFrame } from "@checkstack/dashboards-common";
import {
  AnnouncementApi,
  type Announcement,
} from "@checkstack/announcement-common";

/**
 * Wall-screen form of the `announcement.dashboard.cards` widget (see
 * `dashboardWidgetSnapshotExtensionPoint`): the announcements shown on the
 * dashboard (display mode `dashboard` or `both`) as a table of title, severity
 * and message, in the operator's order.
 *
 * Access: announcements are public to everyone they are visible to, so no
 * resource gate applies. The read is made by the trusted service client, which
 * has no signed-in user, so only announcements with visibility `all` (shown to
 * unauthenticated visitors) are served: an anonymous screen never shows an
 * announcement meant for signed-in users only.
 */
export const ANNOUNCEMENTS_WIDGET_ID = "announcement.dashboard.cards";

const COLUMNS: TableFrame["columns"] = [
  { key: "title", label: "Announcement", type: "string" },
  { key: "severity", label: "Severity", type: "string" },
  { key: "message", label: "Message", type: "string" },
];

/** PURE: the announcements a wall may show, as a table frame. */
export function buildAnnouncementsFrame({
  announcements,
}: {
  announcements: readonly Announcement[];
}): TableFrame {
  return {
    kind: "table",
    columns: COLUMNS,
    rows: announcements
      .filter(
        (a) =>
          a.visibility === "all" &&
          (a.displayMode === "dashboard" || a.displayMode === "both"),
      )
      .map((a) => ({
        title: a.title,
        severity: a.severity,
        message: a.message,
      })),
  };
}

export const announcementsWidgetReader: DashboardWidgetSnapshotReader = {
  widgetId: ANNOUNCEMENTS_WIDGET_ID,
  async read({ rpcClient }) {
    const { announcements } = await rpcClient
      .forPlugin(AnnouncementApi)
      .getActiveAnnouncements({ includeDismissed: true });
    return {
      status: "ok",
      visualization: "dashboards.table",
      title: "Announcements",
      frames: [buildAnnouncementsFrame({ announcements })],
    };
  },
};
