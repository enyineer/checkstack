import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the API Docs plugin.
 */
export const apiDocsAccess = {
  /**
   * View API documentation.
   * Enabled for authenticated users by default.
   */
  view: defineAccessRule({ plugin: pluginMetadata, resource: "api-docs", label: "API documentation", labelPlural: "API documentation", level: "read", description: "View API Documentation" }),
};
