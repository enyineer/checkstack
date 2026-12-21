import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { automationContract } from "./rpc-contract";

/**
 * Settings > Organization > Automations (`/settings/automations`): the
 * instance-wide automation settings. One definition shared by the settings UI,
 * the command palette and `command.findSettings`.
 */
export const automationSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "automations",
  group: "organization",
  label: "Automations",
  description: "How long finished automation runs and their artifacts are kept.",
  icon: "Workflow",
  routes: { page: "settings", section: "settingsSection" },
  keywords: ["automation", "runs", "artifacts", "cleanup", "delete old"],
  order: 8,
  sections: [
    {
      id: "retention",
      label: "Run retention",
      description:
        "How long finished runs, their steps and their artifacts are kept before they are deleted.",
      keywords: ["retention", "cleanup", "history", "artifacts"],
      gate: { procedure: automationContract.setRunRetentionSettings },
      fields: [
        { id: "enabled", label: "Delete finished runs automatically" },
        { id: "retentionDays", label: "Keep runs for" },
      ],
      aiTools: [
        "automation.getRunRetentionSettings",
        "automation.setRunRetentionSettings",
      ],
    },
  ],
});
