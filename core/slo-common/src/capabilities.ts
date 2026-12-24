import { defineCapabilities } from "@checkstack/common";
import { catalogCapabilities, catalogResourceTypes } from "@checkstack/catalog-common";

import { sloAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/** SLO capabilities. SLOs have no operate level: nothing acts on an SLO without changing it. */
export const sloCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewSlos: {
      title: "View SLOs",
      description: "See SLOs, how much downtime each still allows, and past downtime.",
      level: "view",
      rules: [sloAccess.slo.read],
      requires: [catalogCapabilities.viewSystems.ref],
      publicSafe: true,
      scopedBy: { type: catalogResourceTypes.system, via: "systemIds" },
    },
    editSlos: {
      title: "Manage SLOs",
      description: "Create, change and delete service level objectives.",
      level: "edit",
      rules: [sloAccess.slo.manage],
      requires: ["viewSlos"],
      scopedBy: { type: catalogResourceTypes.system, via: "systemIds" },
    },
  },
});
