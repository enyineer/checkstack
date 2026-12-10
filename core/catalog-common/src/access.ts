import { defineAccessRule, defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * The catalog's team-scopable resources.
 *
 * Systems, groups, and environments are team-manageable: their WRITES
 * (create/update/delete) are team-scoped, and a caller who may create systems
 * may also create groups/environments (see the create procs'
 * `alsoAcceptCreatorOf` sibling gate). Their READS are not team-filtered -
 * groups and environments are shared browse facets every reader sees (signed-in
 * users by default; guests only when the Anonymous role holds the rule) - except an
 * environment's key/value fields, which only callers who could attach a system
 * to it (or edit it) receive (see `decideEnvironmentFieldsScope`). Views remain
 * global.
 */
export const catalogSystemResource = defineResource(pluginMetadata, "system", {
  label: "System",
  levels: {
    read: { description: "View systems in catalog" },
    manage: { description: "Create, update, and delete systems" },
  },
});

/**
 * Group access. Reads are not team-filtered (shared browse facet); writes are
 * team-scoped (create-mode owner grant + per-instance manage). A system
 * creator may also create groups (create proc's `alsoAcceptCreatorOf`).
 */
export const catalogGroupResource = defineResource(pluginMetadata, "group", {
  label: "Group",
  levels: {
    read: { description: "View groups" },
    manage: { description: "Create, update, and delete groups" },
  },
});

/**
 * Environment access. A sibling of groups: a free-form set of custom fields
 * that any system can belong to many-to-many. Reads are not team-filtered
 * (shared browse facet); writes are team-scoped (create-mode owner grant +
 * per-instance manage). A system creator may also create environments (create
 * proc's `alsoAcceptCreatorOf`).
 */
export const catalogEnvironmentResource = defineResource(
  pluginMetadata,
  "environment",
  {
    label: "Environment",
    levels: {
      read: { description: "View environments" },
      manage: { description: "Create, update, and delete environments" },
    },
  },
);

/** Saved views: global and user-only, not team-scopable (plain rules). */
export const catalogViewRules = {
  read: defineAccessRule(pluginMetadata, {
    resource: "view",
    level: "read",
    description: "View saved views",
  }),
  manage: defineAccessRule(pluginMetadata, {
    resource: "view",
    level: "manage",
    description: "Manage saved views",
  }),
};

/** Rules by name, for `proc({ access: [...] })`. */
export const catalogAccess = {
  system: catalogSystemResource.rules,
  group: catalogGroupResource.rules,
  environment: catalogEnvironmentResource.rules,
  view: catalogViewRules,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const catalogResourceTypes = {
  system: catalogSystemResource.type,
  group: catalogGroupResource.type,
  environment: catalogEnvironmentResource.type,
};
