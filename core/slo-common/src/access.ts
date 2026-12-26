import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * SLOs: a team-scopable resource. Read is for viewing SLO status; manage
 * requires authentication (create, edit, delete SLOs).
 */
export const sloResource = defineResource({
  plugin: pluginMetadata,
  id: "slo",
  label: "SLO",
  labelPlural: "SLOs",
  levels: {
    read: { description: "View SLOs and how much downtime each still allows" },
    manage: { description: "Create, edit, and delete SLOs" },
  },
});

/** Rules by name, for `proc({ access: [...] })`. */
export const sloAccess = {
  slo: sloResource.rules,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const sloResourceTypes = {
  slo: sloResource.type,
};
