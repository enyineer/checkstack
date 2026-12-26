import { defineSettingsSection, settingsFieldsFromSchema } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { updatesContract } from "./rpc-contract";
import { updatesSettings } from "./update-check-settings";

/**
 * Settings > About this installation > Updates (`/settings/about/updates`),
 * contributed to the about plugin's page by its id. One definition shared by
 * the settings UI, the command palette and `command.findSettings`. Global-only:
 * the settings are instance-wide.
 */
export const updatesSettingsSection = defineSettingsSection({
  pageId: "about",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "updates",
    label: "Updates",
    description:
      "Whether Checkstack looks for a newer release on GitHub, and which releases count.",
    keywords: ["update", "upgrade", "release", "version", "notify", "update check", "what changed", "migration"],
    gate: { procedure: updatesContract.updateUpdatesSettings },
    route: {
      key: "settings",
      legacy: ["/settings/updates", "/settings/updates/:section"],
    },
    fields: settingsFieldsFromSchema({ schema: updatesSettings.schema }),
    aiTools: [
      "updates.getStatus",
      "updates.checkNow",
      "updates.getUpdatesSettings",
      "updates.updateUpdatesSettings",
      "updates.getUpgradeSummary",
    ],
    order: 1,
  },
});
