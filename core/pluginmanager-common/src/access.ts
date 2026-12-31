import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Plugin Manager.
 *
 * The plugin system runs arbitrary code with full platform access — only
 * trusted operators should hold the `manage` rule, which covers both
 * installing and uninstalling plugins.
 */
export const pluginManagerAccess = {
  view: defineAccessRule({ plugin: pluginMetadata, resource: "plugin", label: "Plugin", labelPlural: "Plugins", level: "read", description: "View installed plugins and install events" }),
  manage: defineAccessRule({ plugin: pluginMetadata, resource: "plugin", label: "Plugin", labelPlural: "Plugins", level: "manage", description: "Install and uninstall plugins" }),
};
