import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { usageReportingAccess } from "./access";

/**
 * Settings > About this installation > Usage reports
 * (`/settings/about/usage-reports`), contributed to the about plugin's page by
 * its id. One definition shared by the settings UI, the command palette and
 * `command.findSettings`. Global-only: the data is instance-wide.
 */
export const usageReportingSettingsSection = defineSettingsSection({
  pageId: "about",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "usage-reports",
    label: "Usage reports",
    description:
      "Choose what anonymous usage data is shared, and see exactly what is sent.",
    keywords: [
      "usage reporting",
      "telemetry",
      "analytics",
      "privacy",
      "opt in",
      "opt out",
      "do not track",
      "DO_NOT_TRACK",
      "usage data",
      "anonymous",
      "consent",
      "next report",
      "last report",
      "preview",
      "what is sent",
    ],
    gate: { anyRule: [usageReportingAccess.settings] },
    route: { key: "settings", legacy: ["/settings/usage-reporting"] },
    fields: [{ id: "level", label: "Reporting level" }],
    // No `setLevel`: consent is a human decision, not an AI tool.
    aiTools: [
      "usage-reporting.getStatus",
      "usage-reporting.previewReport",
      "usage-reporting.getLastReport",
    ],
    order: 2,
  },
});
