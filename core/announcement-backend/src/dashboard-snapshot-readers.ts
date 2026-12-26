import type { DashboardWidgetSnapshotReader } from "@checkstack/dashboards-backend-api";
import type { TableFrame } from "@checkstack/dashboards-common";
import {
  ANNOUNCEMENT_SEVERITY_LABELS,
  AnnouncementApi,
  type Announcement,
} from "@checkstack/announcement-common";

/**
 * Wall-screen form of the `announcement.dashboard.cards` widget (see
 * `dashboardWidgetSnapshotExtensionPoint`): the announcements the link's
 * CREATOR sees on their dashboard (display mode `dashboard` or `both`), as a
 * table of title, severity and message, in the operator's order. That is
 * exactly what the in-app card shows: title, severity and message, nothing more.
 *
 * Access: a link's creator is always signed in, so they see announcements of
 * visibility `all` AND `authenticated`. The trusted service client has no
 * signed-in user (its `getActiveAnnouncements` is the anonymous view), so the
 * reader lists every announcement and applies the active flag, the schedule
 * window and the display mode itself. Dismissals are personal and do not apply
 * to a shared screen.
 */
export const ANNOUNCEMENTS_WIDGET_ID = "announcement.dashboard.cards";

const COLUMNS: TableFrame["columns"] = [
  { key: "title", label: "Announcement", type: "string" },
  { key: "severity", label: "Severity", type: "string" },
  { key: "message", label: "Message", type: "string" },
];

/** PURE: the announcements the creator sees on their dashboard, as a table frame. */
export function buildAnnouncementsFrame({
  announcements,
  now,
}: {
  announcements: readonly Announcement[];
  now: Date;
}): TableFrame {
  const t = now.getTime();
  return {
    kind: "table",
    columns: COLUMNS,
    rows: announcements
      .filter(
        (a) =>
          a.active &&
          (a.startsAt === undefined || new Date(a.startsAt).getTime() <= t) &&
          (a.expiresAt === undefined || new Date(a.expiresAt).getTime() >= t) &&
          (a.displayMode === "dashboard" || a.displayMode === "both"),
      )
      .map((a) => ({
        title: a.title,
        severity: ANNOUNCEMENT_SEVERITY_LABELS[a.severity],
        message: a.message,
      })),
  };
}

export const announcementsWidgetReader: DashboardWidgetSnapshotReader = {
  async read({ rpcClient }) {
    const { announcements } = await rpcClient
      .forPlugin(AnnouncementApi)
      .listAllAnnouncements();
    return {
      status: "ok",
      visualization: "dashboards.table",
      title: "Announcements",
      frames: [buildAnnouncementsFrame({ announcements, now: new Date() })],
    };
  },
};
