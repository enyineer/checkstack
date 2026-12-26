import { defineCapabilities } from "@checkstack/common";
import { notificationAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Notification capabilities. Reading and managing your own notifications,
 * subscriptions and channels is personal state of the signed-in user and needs
 * no capability.
 *
 * - `send` sends a notification to a chosen user or to the subscribers of
 *   something. The RULE is an operate rule (so notification settings admins
 *   hold it by implication), but the CAPABILITY sits on the `admin` level on
 *   purpose: it reaches real people on every channel with a message the sender
 *   writes, so it must not ride along with the Responder or Editor presets. It
 *   is meant for admins and for the service accounts that automations run as.
 * - `manage` configures delivery strategies and retention and reads delivery
 *   attempts (which show recipients and provider errors).
 */
export const notificationCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    send: {
      title: "Send notifications",
      description:
        "Send a message to a chosen user, or to the subscribers of a system or group, through their enabled channels.",
      level: "admin",
      rules: [notificationAccess.send],
    },
    manage: {
      title: "Manage notification settings",
      description:
        "Set up delivery channels, decide how long notifications are kept, and see deliveries.",
      level: "admin",
      rules: [notificationAccess.admin],
      requires: ["send"],
    },
  },
});
