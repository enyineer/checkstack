import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { healthCheckContract } from "./rpc-contract";

/**
 * Settings > Platform > Health checks (`/settings/health-checks`): the
 * platform-wide defaults every health check assignment inherits. One
 * definition shared by the settings UI, the command palette and
 * `command.findSettings`.
 *
 * Gated on the procedure that WRITES the defaults: the backend authorizes it
 * with the global manage rule only (a team grant never changes notifications
 * for every team), so only those callers see the page.
 */
export const healthCheckSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "health-checks",
  group: "platform",
  label: "Health checks",
  description: "Platform-wide defaults that every health check assignment inherits.",
  icon: "Activity",
  keywords: [
    "health checks",
    "notification defaults",
    "health check notifications",
    "de-escalation",
    "defaults",
  ],
  order: 21,
  sections: [
    {
      id: "notification-defaults",
      label: "Notification defaults",
      description:
        "Applies to every health check assignment set to use the platform defaults. Assignments with their own settings are unaffected.",
      keywords: ["notification defaults", "notifications", "de-escalation", "suppress"],
      gate: { procedure: healthCheckContract.setPlatformNotificationDefaults },
      fields: [
        { id: "suppressDeEscalations", label: "Suppress de-escalation notifications" },
      ],
      aiTools: [
        "healthcheck.getPlatformNotificationDefaults",
        "healthcheck.setPlatformNotificationDefaults",
      ],
    },
  ],
});
