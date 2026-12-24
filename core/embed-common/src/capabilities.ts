import { defineCapabilities } from "@checkstack/common";

import { embedAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the embed platform. Reading widgets is a plain view; the
 * per-surface admin toggles are admin.
 */
export const embedCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View embeds",
      description:
        "See the widgets a host surface shows and their data, filtered to what the viewer may read in Checkstack.",
      level: "view",
      rules: [embedAccess.read],
    },
    manage: {
      title: "Configure embeds",
      description:
        "Choose which widgets each host surface shows (the tab and the status card of a Backstage component, the home page).",
      level: "admin",
      rules: [embedAccess.manage],
      requires: ["view"],
    },
  },
});
