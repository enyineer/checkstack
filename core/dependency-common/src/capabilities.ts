import { defineCapabilities } from "@checkstack/common";
import { catalogCapabilities, catalogResourceTypes } from "@checkstack/catalog-common";

import { dependencyAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Dependency capabilities.
 *
 * "View dependencies" claims BOTH the dependency rule (warnings and a system's
 * dependency list) and the legacy map rule: the dependency map is another view
 * of the same data, so one capability covers the system page Dependencies tab,
 * the warning badges and the full map.
 */
export const dependencyCapabilities = defineCapabilities(pluginMetadata, {
  viewDependencies: {
    title: "View dependencies",
    description:
      "See which systems depend on each other, dependency warnings and the dependency map.",
    level: "view",
    rules: [dependencyAccess.dependency.read, dependencyAccess.map],
    requires: [catalogCapabilities.viewSystems.ref],
    publicSafe: true,
    scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
  },
  editDependencies: {
    title: "Edit dependencies",
    description: "Create, change and delete dependencies between systems.",
    level: "edit",
    rules: [dependencyAccess.dependency.manage],
    requires: ["viewDependencies"],
    scopedBy: { type: catalogResourceTypes.system, via: "systemId" },
  },
});
