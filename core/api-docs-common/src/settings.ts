import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { apiDocsAccess } from "./access";

/**
 * Settings > Personal > Developer tools (`/settings/developer`): the REST API
 * reference. Other plugins contribute sections by page id (GitOps adds the
 * kind registry). api-docs has no backend, so `command-backend` registers this
 * descriptor for the palette and the `findSettings` tool.
 */
export const apiDocsSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "developer",
  group: "personal",
  label: "Developer tools",
  description: "API reference and schemas for building on Checkstack.",
  icon: "FileCode",
  routes: { page: "docs", section: "section", legacy: ["/api-docs"] },
  keywords: ["api", "openapi", "rest", "sdk", "developer"],
  order: 4,
  sections: [
    {
      id: "api",
      label: "API reference",
      description:
        "Every REST endpoint with its access rule, input and output schema.",
      keywords: ["openapi", "endpoints", "rest", "curl"],
      gate: { anyRule: [apiDocsAccess.view] },
    },
  ],
});
