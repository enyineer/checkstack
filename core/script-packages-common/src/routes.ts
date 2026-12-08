import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the script-packages plugin (Settings > Platform >
 * Script packages). The sandbox policy is the page's second section and keeps
 * its own static route, which outranks the `:section` route.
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
        sections: [
          { id: "packages", label: "Packages" },
          { id: "sandbox", label: "Sandbox" },
        ],
      },
      legacy: ["/script-packages"],
    },
    sandbox: {
      path: "/script-packages/sandbox",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Script packages",
        listed: false,
        keywords: ["sandbox policy", "network", "isolation"],
      },
      legacy: ["/script-packages/sandbox"],
    },
    section: {
      path: "/script-packages/:section",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Script packages",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);
