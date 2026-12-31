import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { incidentMessages } from "./messages";

/**
 * Incidents: a team-scopable resource with read, operate and manage levels.
 * Read is public-safe. Operate is "respond to incidents": declare, post and edit
 * your own updates, resolve, add links. Manage edits any incident, deletes, and
 * runs the bulk actions. Scoping is declared per procedure (`instanceAccess`).
 */
export const incidentResource = defineResource({
  plugin: pluginMetadata,
  id: "incident",
  label: incidentMessages.incident,
  labelPlural: incidentMessages.incidents,
  levels: {
    read: { description: "View incidents" },
    operate: {
      description:
        "Respond to incidents - declare, post updates, resolve, and add links",
    },
    manage: {
      description:
        "Manage incidents - edit any incident or update, delete, and use bulk actions",
    },
  },
});

/**
 * "See sensitive detail": the internal-audience updates, internal links and
 * the edit history of incident updates. A DIFFERENT noun than `incident`, so
 * holding `incident.incident.manage` does not imply it; the Manage incidents
 * capability requires the View internal incident updates capability instead.
 * Enforced in the read handlers (audience grading), not on a procedure.
 */
export const incidentInternalRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "incident-internal", label: "Incident internals", labelPlural: "Incident internals",
  level: "read",
  description: "View internal incident updates, internal links and edit history",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const incidentAccess = {
  incident: incidentResource.rules,
  internal: incidentInternalRule,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const incidentResourceTypes = {
  incident: incidentResource.type,
};
