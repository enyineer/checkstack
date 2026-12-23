import { defineCapabilities } from "@checkstack/common";

import { satelliteAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the satellite plugin. A satellite authenticates with a token
 * that is shown on register and rotate, so managing satellites is admin.
 */
export const satelliteCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View satellites",
      description:
        "See the registered satellites with their status, region and version.",
      level: "view",
      rules: [satelliteAccess.satellite.read],
    },
    manage: {
      title: "Manage satellites",
      description:
        "Register, change, delete and re-key satellites, the remote agents that run checks from other networks.",
      level: "admin",
      rules: [satelliteAccess.satellite.manage],
      requires: ["view"],
    },
  },
});
