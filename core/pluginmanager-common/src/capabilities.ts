import { defineCapabilities } from "@checkstack/common";
import { pluginManagerAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Plugin Manager. Plugins run arbitrary code with full
 * platform access, so both are `admin`: even the install history is operator
 * information.
 */
export const pluginmanagerCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View installed plugins",
      description: "See installed plugins, their versions and the install history.",
      level: "admin",
      rules: [pluginManagerAccess.view],
    },
    manage: {
      title: "Install and remove plugins",
      description:
        "Install, update and uninstall plugins. Plugins run code with full platform access, so only grant this to trusted operators.",
      level: "admin",
      rules: [pluginManagerAccess.manage],
      requires: ["view"],
    },
  },
});
