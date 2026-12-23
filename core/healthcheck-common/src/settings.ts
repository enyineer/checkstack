import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { healthCheckContract } from "./rpc-contract";

/**
 * Settings > Platform > Health check settings (`/settings/health-checks`): the
 * platform-wide defaults every check uses unless it sets its own. One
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
  label: "Health check settings",
  description: "Defaults every health check uses unless it sets its own.",
  icon: "Activity",
  keywords: [
    "health checks",
    "notification defaults",
    "health check notifications",
    "de-escalation",
    "defaults",
    "retention",
    "thresholds",
  ],
  order: 21,
  sections: [
    {
      id: "notification-defaults",
      label: "Notification defaults",
      description:
        "Every check uses these unless it sets its own. A check or system with its own settings is unaffected.",
      keywords: ["notification defaults", "notifications", "de-escalation", "suppress"],
      gate: { procedure: healthCheckContract.setPlatformNotificationDefaults },
      fields: [
        { id: "suppressDeEscalations", label: "Stay quiet when a system improves but is not yet healthy" },
      ],
      aiTools: [
        "healthcheck.getPlatformNotificationDefaults",
        "healthcheck.setPlatformNotificationDefaults",
      ],
    },
  ],
});
