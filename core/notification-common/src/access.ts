import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Notification plugin.
 */
export const notificationAccess = {
  /**
   * Configure notification settings and send broadcasts.
   */
  admin: defineAccessRule({ plugin: pluginMetadata, resource: "notification", label: "Notification", labelPlural: "Notifications", level: "manage", description: "Configure notification settings and send broadcasts" }),
  /**
   * Send transactional notifications and notify followers. Granted to
   * service-account identities (e.g. an automation's `runAs`) so they can
   * call `sendTransactional` / `notifyFollowers` without the broad
   * `admin` capability. Trusted backend services bypass access checks and do
   * not need this rule.
   *
   * An OPERATE rule on the same `notification` noun as `admin` (it was
   * `notification.send.manage`, a verb hidden in the resource name), so
   * `notification.notification.manage` implies it.
   */
  send: defineAccessRule({ plugin: pluginMetadata, resource: "notification", label: "Notification", labelPlural: "Notifications", level: "operate", description: "Send transactional notifications and notify followers" }),
};
