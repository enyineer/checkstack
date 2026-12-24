import { defineCapabilities } from "@checkstack/common";

import { triageAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Triage capabilities. Triage is a platform plugin and cannot require domain
 * capabilities: which systems a problem list shows is decided per source and per
 * system at read time, so an admin grants "View what needs attention" together with the
 * domain view capabilities (the Viewer preset does).
 */
export const triageCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewIssues: {
      title: "View what needs attention",
      description:
        "See the current problems on Home and on system pages, see your own tasks, and hide a system for a while.",
      level: "view",
      group: "Problems",
      rules: [triageAccess.issues],
      publicSafe: true,
    },
    acknowledgeIssues: {
      title: "Acknowledge problems",
      description:
        "Say that you are handling a system, so others see that somebody is on it.",
      level: "operate",
      group: "Problems",
      rules: [triageAccess.acknowledge],
      requires: ["viewIssues"],
    },
    viewWalls: {
      title: "View wall screens",
      description: "Open wall screens that were shared by link, without signing in.",
      level: "view",
      group: "Problems",
      rules: [triageAccess.wallView],
      publicSafe: true,
    },
    manageWallLinks: {
      title: "Manage wall links",
      description:
        "Create and revoke wall links, which show systems to anyone holding the link.",
      level: "admin",
      group: "Problems",
      rules: [triageAccess.wallLinks],
      requires: ["viewIssues"],
    },
  },
});
