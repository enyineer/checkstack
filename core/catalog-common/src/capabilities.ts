import { defineCapabilities } from "@checkstack/common";

import { catalogAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Catalog capabilities: what an admin grants for systems, groups,
 * and environments.
 *
 * `system.manage` also deletes (a team owner needs that), so "Edit systems" sits
 * on the edit level and is the highest catalog capability; there is no catalog
 * operate level (nothing acts on a system without changing it).
 */
export const catalogCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewSystems: {
      title: "View systems",
      description:
        "See systems, groups and environments in the catalog.",
      level: "view",
      rules: [
        catalogAccess.system.read,
        catalogAccess.group.read,
        catalogAccess.environment.read,
      ],
      publicSafe: true,
    },
    editSystems: {
      title: "Manage systems",
      description:
        "Create, change and delete systems, groups and environments, including their contacts, links and group membership.",
      level: "edit",
      rules: [
        catalogAccess.system.manage,
        catalogAccess.group.manage,
        catalogAccess.environment.manage,
      ],
      requires: ["viewSystems"],
    },
  },
});
