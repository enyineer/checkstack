import { accessPair, resourceType } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the catalog's team-scopable resources.
 * Reference these (never a raw `"catalog.system"` string) at capability call
 * sites - `useProcedureAccess`, `useCanAccessType`, `useResourceAccess`, and a
 * route's `manageCapability` - so a typo fails typecheck.
 */
export const catalogResourceTypes = {
  system: resourceType(pluginMetadata, "system"),
  group: resourceType(pluginMetadata, "group"),
  environment: resourceType(pluginMetadata, "environment"),
};

/**
 * Access rules for the Catalog plugin.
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
export const catalogAccess = {
  /**
   * System access with team-based filtering.
   * - Read: View systems (filtered by team grants if no global access)
   * - Manage: Create, update, delete systems
   */
  system: accessPair(
    "system",
    {
      read: {
        description: "View systems in catalog",
        isDefault: true,
      },
      manage: {
        description: "Create, update, and delete systems",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "System",
    },
  ),

  /**
   * Group access. Reads are not team-filtered (shared browse facet); writes are
   * team-scoped (create-mode owner grant + per-instance manage). A system
   * creator may also create groups (create proc's `alsoAcceptCreatorOf`).
   */
  group: accessPair(
    "group",
    {
      read: {
        description: "View groups",
        isDefault: true,
      },
      manage: {
        description: "Create, update, and delete groups",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "Group",
    },
  ),

  /**
   * Environment access. A sibling of groups: a free-form set of custom fields
   * that any system can belong to many-to-many. Reads are not team-filtered
   * (shared browse facet); writes are team-scoped (create-mode owner grant + per-instance
   * manage). A system creator may also create environments (create proc's
   * `alsoAcceptCreatorOf`).
   */
  environment: accessPair(
    "environment",
    {
      read: {
        description: "View environments",
        isDefault: true,
      },
      manage: {
        description: "Create, update, and delete environments",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "Environment",
    },
  ),

  /**
   * View access (global, user-only).
   */
  view: accessPair(
    "view",
    {
      read: {
        description: "View saved views",
        isDefault: true,
      },
      manage: {
        description: "Manage saved views",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
    },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const catalogAccessRules = [
  catalogAccess.system.read,
  catalogAccess.system.manage,
  catalogAccess.group.read,
  catalogAccess.group.manage,
  catalogAccess.environment.read,
  catalogAccess.environment.manage,
  catalogAccess.view.read,
  catalogAccess.view.manage,
];
