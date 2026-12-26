import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { satelliteAccess } from "./access";

/**
 * Settings > Platform > Satellites (`/settings/satellites`): remote probe
 * agents, their status and tokens.
 */
export const satelliteSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "satellites",
  group: "platform",
  label: "Satellites",
  description: "Remote agents that run health checks from other networks.",
  icon: "Satellite",
  routes: { page: "list", legacy: ["/satellite"] },
  keywords: ["agents", "remote probes", "regions", "token"],
  order: 2,
  sections: [
    {
      id: "satellites",
      label: "Registered satellites",
      description: "Registered satellites with their status and region.",
      keywords: ["online", "replace token", "rotate token", "register"],
      gate: { anyRule: [satelliteAccess.satellite.manage] },
      aiTools: [
        "satellite.listSatellites",
        "satellite.createSatellite",
        "satellite.updateSatellite",
        "satellite.deleteSatellite",
      ],
    },
  ],
});
