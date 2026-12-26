import { defineCapabilities } from "@checkstack/common";
import { apiDocsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the API docs plugin. The documentation only describes the
 * API; every call still needs the caller's own access, so reading it is a
 * `view` capability (not public-safe: it is for signed-in users).
 */
export const apiDocsCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View API documentation",
      description: "Browse the interactive API reference and the OpenAPI document.",
      level: "view",
      rules: [apiDocsAccess.view],
    },
  },
});
