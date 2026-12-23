import { defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * A dependency edge: a team-scopable resource. An edge has no owning team of
 * its own: it inherits through BOTH of its systems (`catalog.system`), so
 * changing it needs a role on the source AND the target (see
 * `docs/.../backend/teams.md`).
 *
 * Read is what "View dependencies" grants: dependency warnings and a system's
 * dependency list AND the full dependency map (the map is another view of the
 * same data, so it is no longer gated separately). It can be held by the
 * Anonymous role: every read only returns edges whose systems the caller may
 * read, so team-private systems never reach a guest.
 */
export const dependencyResource = defineResource({
  plugin: pluginMetadata,
  id: "dependency",
  label: "Dependency",
  labelPlural: "Dependencies",
  levels: {
    read: {
      description: "View dependency warnings on systems and the dashboard",
    },
    manage: {
      description:
        "Manage system dependencies - create, edit, and delete dependency relationships",
    },
  },
});

/** Rules by name, for `proc({ access: [...] })`. */
export const dependencyAccess = {
  dependency: dependencyResource.rules,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const dependencyResourceTypes = {
  dependency: dependencyResource.type,
};
