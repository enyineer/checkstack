import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { problemsContract } from "./rpc-contract";

/**
 * Settings > Platform > Problem settings (`/settings/problems`): how long closed
 * problems are kept. One definition shared by the settings UI, the command
 * palette and `command.findSettings`.
 */
export const problemsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "problems",
  group: "platform",
  label: "Problem settings",
  description: "How long closed problems, their timeline and their links are kept.",
  icon: "CircleExclamationPoint",
  keywords: ["problems", "retention", "cleanup", "history", "delete old"],
  order: 20,
  sections: [
    {
      id: "retention",
      label: "Retention",
      description: "Open, recovering and flapping problems are never deleted.",
      keywords: ["retention", "days", "cleanup"],
      gate: { procedure: problemsContract.setRetentionSettings },
      fields: [{ id: "retentionDays", label: "Keep closed problems for" }],
      aiTools: ["problems.getRetentionSettings", "problems.setRetentionSettings"],
    },
  ],
});
