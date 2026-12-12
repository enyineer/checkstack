import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { usageReportingAccess } from "./access";

/**
 * Settings > Platform > Usage reporting (`/settings/usage-reporting`). One
 * definition shared by the settings UI, the command palette and
 * `command.findSettings`. Global-only: the data is instance-wide.
 */
export const usageReportingSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "usage-reporting",
  group: "platform",
  label: "Usage reporting",
  description:
    "Choose what anonymous usage data this instance shares, and see exactly what is sent.",
  icon: "ChartColumn",
  routes: { page: "settings" },
  keywords: [
    "telemetry",
    "analytics",
    "privacy",
    "opt out",
    "do not track",
    "usage data",
    "anonymous",
  ],
  order: 8,
  sections: [
    {
      id: "level",
      label: "Level",
      description: "What this instance reports: off, basic, usage or errors.",
      keywords: ["opt in", "opt out", "share", "consent", "DO_NOT_TRACK"],
      gate: { anyRule: [usageReportingAccess.settings] },
      fields: [{ id: "level", label: "Reporting level" }],
      // No `setLevel`: consent is a human decision, not an AI tool.
      aiTools: ["usage-reporting.getStatus", "usage-reporting.previewReport"],
      order: 1,
    },
    {
      id: "next-report",
      label: "Next report",
      description: "Exactly what the next report would contain.",
      keywords: ["preview", "payload", "what is sent"],
      gate: { anyRule: [usageReportingAccess.settings] },
      aiTools: ["usage-reporting.previewReport"],
      order: 2,
    },
    {
      id: "last-report",
      label: "Last report",
      description: "The report that was last sent, and whether it arrived.",
      keywords: ["sent", "history", "status"],
      gate: { anyRule: [usageReportingAccess.settings] },
      aiTools: ["usage-reporting.getLastReport"],
      order: 3,
    },
  ],
});
