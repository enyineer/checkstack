import { defineCapabilities } from "@checkstack/common";
import { incidentAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { catalogCapabilities } from "@checkstack/catalog-common";

/**
 * Incident capabilities: what an admin grants.
 *
 * - `view` (view): see incidents; public-safe so a guest can see the status.
 * - `viewInternal` (operate): the sensitive half of an incident, i.e. internal
 *   updates, internal links and edit history. It is its own capability so it is
 *   an explicit grant instead of a side effect of "manage".
 * - `respond` (operate): the on-call actions on an incident (declare, post and
 *   edit your own updates, resolve, add links).
 * - `manage` (edit): edit any incident or update, delete, bulk delete. Incidents
 *   are operational records, not platform settings, so this is `edit` (the
 *   Editor preset) and not `admin`; the team-scoped owner of a system can
 *   already do the same on its own incidents.
 */
export const incidentCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View incidents",
      description: "See incidents, their public updates and their links.",
      level: "view",
      rules: [incidentAccess.incident.read],
      requires: [catalogCapabilities.viewSystems.ref],
      publicSafe: true,
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    viewInternal: {
      title: "View internal incident updates",
      description:
        "See internal-only updates, internal links and the edit history of incident updates.",
      level: "operate",
      rules: [incidentAccess.internal],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    respond: {
      title: "Respond to incidents",
      description:
        "Declare incidents, post and edit your own updates, resolve incidents and add links.",
      level: "operate",
      rules: [incidentAccess.incident.operate],
      requires: ["view", "viewInternal"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    manage: {
      title: "Manage incidents",
      description:
        "Edit any incident or update, delete incidents and use the bulk actions.",
      level: "edit",
      rules: [incidentAccess.incident.manage],
      requires: ["respond"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
  },
});
