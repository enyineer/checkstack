import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Announcement plugin.
 * Announcements don't use instance-level access (no teams/resource filtering).
 * Only a single "manage" rule is needed — reading active announcements is public.
 */
export const announcementAccess = {
  /** Manage announcements — create, edit, and delete. Admin-only. */
  manage: defineAccessRule({ plugin: pluginMetadata, resource: "announcement", label: "Announcement", labelPlural: "Announcements", level: "manage", description: "Manage announcements — create, edit, and delete" }),
};
