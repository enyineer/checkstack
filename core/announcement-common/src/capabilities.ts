import { defineCapabilities } from "@checkstack/common";
import { announcementAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Announcement capabilities.
 *
 * Reading active announcements has no rule on purpose: the banner is shown to
 * every visitor (guests included) and dismissing is personal state. Only
 * writing is a capability. It is `admin` (not `edit`): an announcement is a
 * platform-wide broadcast that every visitor sees, which keeps today's
 * "admin-only" behaviour instead of handing it to the Editor preset.
 */
export const announcementCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    manage: {
      title: "Manage announcements",
      description:
        "Create, edit, reorder and delete the announcements shown to every visitor.",
      level: "admin",
      rules: [announcementAccess.manage],
    },
  },
});
