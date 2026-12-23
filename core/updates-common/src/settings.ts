import { defineSettingsPage, settingsFieldsFromSchema } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { updatesContract } from "./rpc-contract";
import { updatesSettings } from "./update-check-settings";

/**
 * Settings > Platform > Updates (`/settings/updates`). One definition shared by
 * the settings UI, the command palette and `command.findSettings`. Global-only:
 * the settings are instance-wide.
 */
export const updatesSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "updates",
  group: "platform",
  label: "Updates",
  description:
    "Check for Checkstack updates. The outbound proxy for calls to the public internet lives on its own page.",
  icon: "CircleArrowUp",
  routes: { page: "settings" },
  keywords: ["update", "upgrade", "release", "version"],
  order: 8,
  sections: [
    {
      id: "update-check",
      label: "Update check",
      description:
        "Whether this instance checks GitHub for a newer Checkstack release, and which releases count.",
      keywords: ["version", "release", "upgrade", "notify"],
      gate: { procedure: updatesContract.updateUpdatesSettings },
      fields: settingsFieldsFromSchema({ schema: updatesSettings.schema }),
      aiTools: [
        "updates.getStatus",
        "updates.checkNow",
        "updates.getUpdatesSettings",
        "updates.updateUpdatesSettings",
      ],
      order: 1,
    },
    {
      id: "last-upgrade",
      label: "What changed",
      description: "What the last upgrade changed for this instance.",
      keywords: ["upgrade", "migration", "new", "changes", "1.0"],
      gate: { procedure: updatesContract.getUpgradeSummary },
      fields: [],
      aiTools: ["updates.getUpgradeSummary"],
      order: 2,
    },
  ],
});
