import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { navigationContract } from "./rpc-contract";

/**
 * Settings > Platform > Findability (`/settings/findability`): the admin
 * opt-in for on-instance findability telemetry and its report. One definition
 * shared by the settings UI, the command palette and `command.findSettings`.
 */
export const findabilitySettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "findability",
  group: "platform",
  label: "Findability",
  description:
    "Opt-in, aggregate counters on how people find pages: searches, dead ends and time to reach a page. Stays on this instance.",
  icon: "Compass",
  routes: { page: "findability", section: "findabilitySection" },
  keywords: ["telemetry", "usage", "analytics", "dead ends", "navigation"],
  order: 7,
  sections: [
    {
      id: "collection",
      label: "Collection",
      description:
        "Turn collection on or off, keep normalized search terms, set retention and delete the data.",
      keywords: ["opt in", "opt out", "privacy", "retention", "search terms"],
      gate: { procedure: navigationContract.getFindabilitySettings },
      fields: [
        { id: "enabled", label: "Collect findability telemetry" },
        { id: "record-search-terms", label: "Keep normalized search terms" },
        { id: "retention-days", label: "Retention (days)" },
      ],
      aiTools: [
        "navigation.getFindabilitySettings",
        "navigation.setFindabilitySettings",
        "navigation.clearFindabilityData",
      ],
    },
    {
      id: "report",
      label: "Report",
      description:
        "Top dead ends, slowest pages to reach, where searches led and searches that led nowhere.",
      keywords: ["dead ends", "slowest", "searches", "not found"],
      gate: { procedure: navigationContract.getFindabilityReport },
      aiTools: ["navigation.getFindabilityReport"],
    },
  ],
});
