import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { navigationContract } from "./rpc-contract";
import { navigationMessages } from "./messages";

/**
 * Settings > Platform > Search and navigation statistics (`/settings/findability`): the admin
 * opt-in for on-instance findability telemetry and its report. One definition
 * shared by the settings UI, the command palette and `command.findSettings`.
 */
export const findabilitySettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "findability",
  group: "platform",
  label: navigationMessages.findability,
  description: navigationMessages.findabilityDescription,
  icon: "Compass",
  routes: { page: "findability", section: "findabilitySection" },
  keywords: ["findability", "telemetry", "usage", "analytics", "dead ends", "navigation"],
  order: 7,
  sections: [
    {
      id: "collection",
      label: navigationMessages.collection,
      description: navigationMessages.collectionDescription,
      keywords: ["opt in", "opt out", "privacy", "retention", "search terms"],
      gate: { procedure: navigationContract.getFindabilitySettings },
      fields: [
        { id: "enabled", label: navigationMessages.collectTelemetry },
        { id: "recordSearchTerms", label: navigationMessages.keepSearchTerms },
        { id: "retentionDays", label: navigationMessages.retentionDays },
      ],
      aiTools: [
        "navigation.getFindabilitySettings",
        "navigation.setFindabilitySettings",
        "navigation.clearFindabilityData",
      ],
    },
    {
      id: "report",
      label: navigationMessages.report,
      description: navigationMessages.reportDescription,
      keywords: ["dead ends", "slowest", "searches", "not found"],
      gate: { procedure: navigationContract.getFindabilityReport },
      aiTools: ["navigation.getFindabilityReport"],
    },
  ],
});
