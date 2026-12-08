import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { announcementAccess } from "./access";

/**
 * Settings > Organization > Announcements (`/settings/announcements`):
 * banners shown to every signed-in user.
 */
export const announcementSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "announcements",
  group: "organization",
  label: "Announcements",
  description: "Banners and messages shown to everyone in your organization.",
  iconName: "Megaphone",
  keywords: ["banner", "broadcast", "message", "notice"],
  order: 2,
  sections: [
    {
      id: "announcements",
      label: "Announcements",
      description: "Create, schedule, order and remove announcements.",
      keywords: ["schedule", "reorder", "severity"],
      gate: { accessRule: announcementAccess.manage },
      aiTools: [
        "announcement.listAllAnnouncements",
        "announcement.createAnnouncement",
        "announcement.updateAnnouncement",
        "announcement.deleteAnnouncement",
        "announcement.reorderAnnouncements",
      ],
    },
  ],
});
