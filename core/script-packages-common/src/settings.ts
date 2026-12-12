import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { scriptPackagesAccess, scriptSandboxAccess } from "./access";

/**
 * Settings > Platform > Script packages (`/settings/script-packages`): npm
 * packages scripts may import, plus the script sandbox policy (its own
 * section route, `/settings/script-packages/sandbox`).
 */
export const scriptPackagesSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "script-packages",
  group: "platform",
  label: "Script packages",
  description:
    "npm packages your scripts can import, and the sandbox scripts run in.",
  icon: "Package",
  routes: {
    page: "settings",
    section: "section",
    legacy: ["/script-packages"],
  },
  keywords: ["npm", "registry", "dependencies", "scripts"],
  order: 3,
  sections: [
    {
      id: "packages",
      label: "Packages",
      description: "Allowed packages, registry, storage and install state.",
      keywords: ["install", "registry", "audit", "storage", "size cap"],
      gate: { anyRule: [scriptPackagesAccess.manage] },
      aiTools: [
        "script-packages.listPackages",
        "script-packages.addPackage",
        "script-packages.removePackage",
        "script-packages.setPackageEnabled",
        "script-packages.getRegistryConfig",
        "script-packages.setRegistryConfig",
        "script-packages.installNow",
      ],
    },
    {
      id: "sandbox",
      label: "Sandbox",
      description: "Network and isolation policy for user scripts.",
      keywords: ["sandbox policy", "network", "isolation"],
      gate: { anyRule: [scriptSandboxAccess.manage] },
      route: { key: "sandbox", legacy: ["/script-packages/sandbox"] },
      aiTools: [
        "script-packages.getSandboxPolicy",
        "script-packages.setSandboxPolicy",
      ],
      order: 1,
    },
  ],
});
