import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { problemsContract } from "./rpc-contract";

/**
 * Settings > Platform > Problems (`/settings/problems`): how long closed
 * problems are kept. One definition shared by the settings UI, the command
 * palette and `command.findSettings`.
 */
export const problemsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "problems",
  group: "platform",
  label: "Problems",
  description: "How long closed problems, their timeline and their links are kept.",
  icon: "CircleExclamationPoint",
  keywords: ["problems", "retention", "cleanup", "history", "delete old"],
  order: 20,
  sections: [
    {
      id: "retention",
      label: "Retention",
      description:
        "How many days a closed problem is kept before it is deleted. Open, recovering and flapping problems are never deleted.",
      keywords: ["retention", "days", "cleanup"],
      gate: { procedure: problemsContract.setRetentionSettings },
      fields: [{ id: "retentionDays", label: "Retention days" }],
      aiTools: ["problems.getRetentionSettings", "problems.setRetentionSettings"],
    },
  ],
});
