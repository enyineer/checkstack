import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { announcementAccess } from "./access";

/**
 * Settings > Organization > Announcements (`/settings/announcements`):
 * banners shown to every signed-in user. New and edit open the full-page
 * editor (`/settings/announcements/new`, `/settings/announcements/:id/edit`).
 */
export const announcementSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "announcements",
  group: "organization",
  label: "Announcements",
  description: "Banners and messages shown to everyone in your organization.",
  icon: "Megaphone",
  routes: { page: "manage", legacy: ["/announcement/manage"] },
  keywords: ["banner", "broadcast", "message", "notice"],
  order: 2,
  sections: [
    {
      id: "announcements",
      label: "Announcements",
      description: "Create, schedule, order and remove announcements.",
      keywords: ["schedule", "reorder", "severity"],
      gate: { anyRule: [announcementAccess.manage] },
      aiTools: [
        "announcement.listAllAnnouncements",
        "announcement.createAnnouncement",
        "announcement.updateAnnouncement",
        "announcement.deleteAnnouncement",
        "announcement.reorderAnnouncements",
      ],
    },
  ],
  // The full-page editor, under the list in the breadcrumbs
  // (Settings / Announcements / New announcement). Same gate as the page.
  subRoutes: [
    { path: "/new", label: "New announcement", key: "create" },
    { path: "/:announcementId/edit", label: "Edit announcement", key: "edit" },
  ],
});
