import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the satellite plugin (Settings > Platform).
 */
export const satelliteRoutes = createRoutes(
  "satellite",
  {
    list: {
      path: "/satellites",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Satellites",
        order: 2,
        keywords: ["agents", "remote probes", "regions"],
      },
      legacy: ["/satellite"],
    },
  },
  { mount: "/settings" },
);
