import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the script-packages plugin (Settings > Platform).
 */
export const scriptPackagesRoutes = createRoutes(
  "script-packages",
  {
    settings: {
      path: "/script-packages",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Script packages",
        order: 3,
        keywords: ["npm", "registry", "dependencies"],
      },
      legacy: ["/script-packages"],
    },
    sandbox: {
      path: "/script-packages/sandbox",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Script sandbox",
        order: 4,
        keywords: ["sandbox policy", "network", "isolation"],
      },
      legacy: ["/script-packages/sandbox"],
    },
  },
  { mount: "/settings" },
);
