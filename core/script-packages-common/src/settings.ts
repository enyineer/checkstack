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
    "Which npm packages scripts may import, and what scripts may do on the server.",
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
      description: "Allowed packages, what is installed, the npm registry and the size limit.",
      keywords: ["install", "registry", "audit", "vulnerabilities", "allowlist", "size cap"],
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
      label: "Script safety",
      description: "What scripts may reach, see and use on the server.",
      keywords: ["sandbox", "policy", "network", "egress", "isolation", "memory", "cpu"],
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
