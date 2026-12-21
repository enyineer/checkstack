import { defineSettings } from "@checkstack/common";
import { healthCheckAccess } from "./access";
import {
  DEFAULT_NOTIFICATION_POLICY,
  NotificationPolicySchema,
} from "./schemas";

/**
 * The platform-wide notification policy defaults: what an assignment inherits
 * when it carries no override of its own. `id` is the PERSISTED config id of
 * the healthcheck plugin's row; the platform serves the get / update
 * procedures.
 *
 * The read is open to any holder of a healthcheck team grant (the assignment
 * editor of a team-scoped manager shows the inherited value); the WRITE stays
 * global because it changes notifications for every team.
 */
export const notificationDefaultsSettings = defineSettings({
  id: "healthcheck.notification-defaults",
  version: 1,
  schema: NotificationPolicySchema,
  default: DEFAULT_NOTIFICATION_POLICY,
  access: {
    read: healthCheckAccess.configuration.read,
    write: healthCheckAccess.configuration.manage,
  },
  readScope: "type",
  update: "replace",
  names: {
    get: "getPlatformNotificationDefaults",
    update: "setPlatformNotificationDefaults",
  },
  ai: {
    get: {
      title: "Get default health check notifications",
      description:
        "Get the platform-wide default notification policy that assignments inherit when they carry no override of their own.",
    },
    update: {
      title: "Update default health check notifications",
      description:
        "Replace the platform-wide default notification policy. This changes the notifications sent for every assignment that inherits the defaults, across all teams.",
    },
  },
});
